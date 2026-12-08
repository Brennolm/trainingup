<?php

namespace App\Support;

use App\Models\Food;
use App\Models\Questionnaire;
use Illuminate\Support\Collection;

/** SPEC 5.3 item 5: which foods a person's answers allow (restrictions and foods they don't eat). */
class DietRules
{
    /** What each restriction rules out (Food::CONTAINS). */
    public const RESTRICTION_EXCLUDES = [
        'vegetarian' => ['meat'],
        'vegan' => ['meat', 'egg', 'dairy'],
        'lactose_free' => ['lactose'],
        'gluten_free' => ['gluten'],
    ];

    /** @return list<string> */
    public static function excludedTags(Questionnaire $q): array
    {
        $tags = [];
        foreach ($q->diet_restrictions ?? [] as $restriction) {
            $tags = [...$tags, ...(self::RESTRICTION_EXCLUDES[$restriction] ?? [])];
        }

        return array_values(array_unique($tags));
    }

    public static function allows(Food $food, Questionnaire $q): bool
    {
        return array_intersect($food->contains, self::excludedTags($q)) === []
            && ! in_array($food->id, $q->excluded_foods ?? [], true);
    }

    /**
     * Active foods of active groups the person can eat, by group id, in the group's order (the
     * first one is the group's default).
     *
     * @return Collection<int, Collection<int, Food>>
     */
    public static function allowedByGroup(Questionnaire $q): Collection
    {
        return Food::base()->whereNotNull('food_group_id')
            ->whereHas('group', fn ($g) => $g->where('is_active', true))
            ->orderBy('sort_order')->orderBy('id')->get()
            ->filter(fn (Food $f) => self::allows($f, $q))
            ->groupBy('food_group_id');
    }
}
