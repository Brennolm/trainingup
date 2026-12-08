<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One version of a meal template (SPEC 5.3 item 3). Never updated: saving a change creates the next
 * version, so plans keep the version they were built from (item 9).
 *
 * @property int $meals_per_day
 * @property int $version
 * @property list<array{name: string, kcal_pct: int, slots: list<array{group: string, food: ?string}>}> $meals
 */
class MealTemplate extends Model
{
    protected $fillable = ['meals_per_day', 'version', 'meals', 'created_by'];

    protected function casts(): array
    {
        return [
            'meals_per_day' => 'integer',
            'version' => 'integer',
            'meals' => 'array',
        ];
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** The current (highest) version of every template. */
    public function scopeCurrent(Builder $query): Builder
    {
        return $query->whereIn('id', fn ($q) => $q->selectRaw('max(id)')->from('meal_templates')->groupBy('meals_per_day'));
    }

    public static function currentFor(int $mealsPerDay): ?self
    {
        return self::where('meals_per_day', $mealsPerDay)->orderByDesc('version')->first();
    }

    /**
     * Stores $meals as the next version, or returns the current one untouched when nothing changed.
     *
     * @return array{0: self, 1: bool} the template and whether a new version was created
     */
    public static function saveVersion(int $mealsPerDay, array $meals, ?User $by): array
    {
        $current = self::currentFor($mealsPerDay);
        if ($current && $current->meals === $meals) {
            return [$current, false];
        }

        return [self::create([
            'meals_per_day' => $mealsPerDay,
            'version' => ($current?->version ?? 0) + 1,
            'meals' => $meals,
            'created_by' => $by?->id,
        ]), true];
    }
}
