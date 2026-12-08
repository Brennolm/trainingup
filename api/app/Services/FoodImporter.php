<?php

namespace App\Services;

use App\Models\Food;
use App\Models\FoodGroup;
use App\Support\FoodRules;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use RuntimeException;

/**
 * Imports the food base (SPEC 7): the equivalence groups (food-groups.csv), every TACO 4th edition
 * food with data (taco.csv, NEPA/UNICAMP) and the reviewed selection that gives foods a group,
 * portion and household measure (foods.csv). Files are `;`-separated UTF-8 (BOM allowed).
 *
 * Only adds what is not in the base yet (groups by slug, TACO foods by number, admin foods by slug),
 * so edits made in the admin are never overwritten. Any invalid row aborts the whole import.
 */
class FoodImporter
{
    public const GROUP_COLUMNS = ['slug', 'name', 'role'];

    public const TACO_COLUMNS = ['taco_number', 'name', 'category', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg'];

    public const FOOD_COLUMNS = [
        'slug', 'taco_number', 'name', 'group', 'portion_g', 'measure', 'measure_plural', 'measure_g', 'by_unit',
        'raw_factor', 'contains', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg',
    ];

    /** Category of foods added by the admin (shopping list section when there is no group). */
    public const ADMIN_CATEGORY = 'Outros';

    /** @return array{groups: int, foods: int} how many were created */
    public function import(string $groupsPath, string $tacoPath, string $foodsPath): array
    {
        $groups = $this->read($groupsPath, self::GROUP_COLUMNS);
        $taco = $this->read($tacoPath, self::TACO_COLUMNS);
        $curated = $this->read($foodsPath, self::FOOD_COLUMNS);

        $this->validateGroups($groups);
        $groupSlugs = array_column($groups, 'slug');
        $tacoRows = $this->tacoRows($taco);
        $curatedRows = $this->curatedRows($curated, $groupSlugs, $tacoRows);

        return DB::transaction(function () use ($groups, $tacoRows, $curatedRows) {
            $createdGroups = 0;
            foreach ($groups as $i => $g) {
                if (! FoodGroup::where('slug', $g['slug'])->exists()) {
                    FoodGroup::create($g + ['sort_order' => $i + 1, 'is_active' => true]);
                    $createdGroups++;
                }
            }
            $groupIds = FoodGroup::pluck('id', 'slug');
            $existingTaco = Food::whereNotNull('taco_number')->pluck('taco_number')->flip();
            $existingSlugs = Food::whereNotNull('slug')->pluck('slug')->flip();
            $createdFoods = 0;

            // Curated foods first (their order inside the group is the file order).
            $byNumber = [];
            foreach ($curatedRows as $order => $row) {
                $number = $row['taco_number'];
                if ($number !== null) {
                    $byNumber[$number] = [$order, $row];

                    continue;
                }
                if (! isset($existingSlugs[$row['slug']])) {
                    Food::create($this->attributes($row, null, $groupIds, $order) + ['source' => Food::ADMIN, 'category' => self::ADMIN_CATEGORY]);
                    $createdFoods++;
                }
            }

            foreach ($tacoRows as $number => $taco) {
                if (isset($existingTaco[$number])) {
                    continue;
                }
                [$order, $row] = $byNumber[$number] ?? [0, null];
                if ($row !== null && isset($existingSlugs[$row['slug']])) {
                    continue;
                }
                Food::create(($row ? $this->attributes($row, $taco, $groupIds, $order) : [
                    'slug' => "taco-{$number}",
                    'name' => $taco['name'],
                    'contains' => [],
                    ...array_intersect_key($taco, array_flip(['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg'])),
                ]) + ['source' => Food::TACO, 'taco_number' => $number, 'category' => $taco['category']]);
                $createdFoods++;
            }

            return ['groups' => $createdGroups, 'foods' => $createdFoods];
        });
    }

    /** @param  array<string, int>|Collection<string, int>  $groupIds */
    private function attributes(array $row, ?array $taco, $groupIds, int $order): array
    {
        $nutrients = ['kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg'];
        $values = $taco !== null ? array_intersect_key($taco, array_flip($nutrients)) : array_intersect_key($row, array_flip($nutrients));

        return [
            'slug' => $row['slug'],
            'name' => $row['name'] !== '' ? $row['name'] : $taco['name'],
            'food_group_id' => $row['group'] !== null ? $groupIds[$row['group']] : null,
            'sort_order' => $order + 1,
            ...$values,
            ...array_intersect_key($row, array_flip(['portion_g', 'measure', 'measure_plural', 'measure_g', 'by_unit', 'raw_factor', 'contains'])),
            'is_active' => true,
        ];
    }

    private function validateGroups(array $groups): void
    {
        $seen = [];
        foreach ($groups as $line => $g) {
            $validator = Validator::make($g, [
                'slug' => ['required', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/', 'max:60'],
                'name' => ['required', 'string', 'max:60'],
                'role' => ['required', Rule::in(FoodGroup::ROLES)],
            ]);
            if ($validator->fails()) {
                throw new RuntimeException("Food groups file, line {$line}: ".$validator->errors()->first());
            }
            if (isset($seen[$g['slug']])) {
                throw new RuntimeException("Food groups file, line {$line}: duplicated slug {$g['slug']}.");
            }
            $seen[$g['slug']] = true;
        }
    }

    /**
     * TACO rows with every macronutrient (the few the table leaves blank are skipped).
     *
     * @return array<int, array<string, mixed>> by TACO number
     */
    private function tacoRows(array $rows): array
    {
        $out = [];
        foreach ($rows as $line => $r) {
            if (! ctype_digit($r['taco_number']) || $r['name'] === '') {
                throw new RuntimeException("TACO file, line {$line}: invalid row.");
            }
            if (in_array('', [$r['kcal'], $r['protein_g'], $r['fat_g'], $r['carbs_g']], true)) {
                continue;
            }
            $out[(int) $r['taco_number']] = [
                'name' => $r['name'],
                'category' => $r['category'] ?: null,
                'kcal' => (float) $r['kcal'],
                'protein_g' => (float) $r['protein_g'],
                'fat_g' => (float) $r['fat_g'],
                'carbs_g' => (float) $r['carbs_g'],
                'fiber_g' => $r['fiber_g'] === '' ? null : (float) $r['fiber_g'],
                'sodium_mg' => $r['sodium_mg'] === '' ? null : (float) $r['sodium_mg'],
            ];
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    private function curatedRows(array $rows, array $groupSlugs, array $tacoRows): array
    {
        $out = [];
        $slugs = [];
        foreach ($rows as $line => $r) {
            $number = $r['taco_number'] === '' ? null : (int) $r['taco_number'];
            $row = [
                'slug' => $r['slug'],
                'taco_number' => $number,
                'name' => $r['name'],
                'group' => $r['group'] !== '' ? $r['group'] : null,
                'portion_g' => $this->number($r['portion_g']),
                'measure' => $r['measure'] !== '' ? $r['measure'] : null,
                'measure_plural' => $r['measure_plural'] !== '' ? $r['measure_plural'] : null,
                'measure_g' => $this->number($r['measure_g']),
                'by_unit' => $r['by_unit'] === '1',
                'raw_factor' => $this->number($r['raw_factor']),
                'contains' => array_values(array_filter(array_map('trim', explode('|', $r['contains'])), fn ($v) => $v !== '')),
                'kcal' => $this->number($r['kcal']),
                'protein_g' => $this->number($r['protein_g']),
                'fat_g' => $this->number($r['fat_g']),
                'carbs_g' => $this->number($r['carbs_g']),
                'fiber_g' => $this->number($r['fiber_g']),
                'sodium_mg' => $this->number($r['sodium_mg']),
            ];

            $rules = [
                'slug' => ['required', 'regex:/^[a-z0-9]+(-[a-z0-9]+)*$/', 'max:120'],
                'group' => ['nullable', Rule::in($groupSlugs)],
                ...FoodRules::presentation(),
                'contains' => ['array'],
                'contains.*' => [Rule::in(Food::CONTAINS)],
            ];
            if ($number === null) {
                $rules += ['name' => ['required', 'string', 'max:120'], ...FoodRules::nutrients()];
            }
            $validator = Validator::make($row, $rules);
            $validator->after(function ($v) use ($row, $number, $tacoRows) {
                if ($number !== null && ! isset($tacoRows[$number])) {
                    $v->errors()->add('taco_number', "TACO food {$number} not found (or without data).");
                }
                if ($row['group'] !== null && $row['portion_g'] === null) {
                    $v->errors()->add('portion_g', 'A food of a group needs its reference portion.');
                }
                if ($row['by_unit'] && $row['measure_g'] === null) {
                    $v->errors()->add('measure_g', 'A food rounded by unit needs the measure in grams.');
                }
            });
            if ($validator->fails()) {
                throw new RuntimeException("Foods file, line {$line} ({$r['slug']}): ".$validator->errors()->first());
            }
            if (isset($slugs[$row['slug']])) {
                throw new RuntimeException("Foods file, line {$line}: duplicated slug {$row['slug']}.");
            }
            $slugs[$row['slug']] = true;
            $out[] = $row;
        }

        return $out;
    }

    private function number(string $value): ?float
    {
        return $value === '' ? null : (float) str_replace(',', '.', $value);
    }

    /** @return array<int, array<string, string>> rows keyed by line number */
    private function read(string $path, array $columns): array
    {
        if (! is_file($path)) {
            throw new RuntimeException("Food file not found: {$path}");
        }
        $handle = fopen($path, 'r');
        $header = fgetcsv($handle, null, ';', '"', '');
        if ($header !== false && isset($header[0])) {
            $header[0] = preg_replace('/^\xEF\xBB\xBF/', '', $header[0]);
        }
        if ($header === false || array_map('trim', $header) !== $columns) {
            fclose($handle);
            throw new RuntimeException(basename($path).': unexpected header (expected '.implode(';', $columns).').');
        }

        $rows = [];
        $line = 1;
        while (($cells = fgetcsv($handle, null, ';', '"', '')) !== false) {
            $line++;
            if ($cells === [null] || implode('', $cells) === '') {
                continue;
            }
            $cells = array_pad(array_map(fn ($c) => trim((string) $c), $cells), count($columns), '');
            $rows[$line] = array_combine($columns, array_slice($cells, 0, count($columns)));
        }
        fclose($handle);

        return $rows;
    }
}
