<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * SPEC 4/5.3/5.4: a food. Base foods come from TACO (`taco`) or the admin (`admin`); a person's
 * own food (`user`) is typed from a package label and only its owner sees it. Nutrients per 100 g.
 *
 * @property list<string> $contains meat, egg, dairy, lactose, gluten
 */
#[Fillable([
    'slug', 'source', 'taco_number', 'owner_user_id', 'name', 'category', 'food_group_id', 'sort_order',
    'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg',
    'portion_g', 'measure', 'measure_plural', 'measure_g', 'by_unit', 'raw_factor', 'contains',
    'label_portion_g', 'is_active',
])]
class Food extends Model
{
    /** "food" is uncountable for the pluralizer. */
    protected $table = 'foods';

    public const TACO = 'taco';

    public const ADMIN = 'admin';

    public const USER = 'user';

    /** What a food may contain (SPEC 5.3 item 5: restrictions). */
    public const CONTAINS = ['meat', 'egg', 'dairy', 'lactose', 'gluten'];

    protected function casts(): array
    {
        return [
            'taco_number' => 'integer',
            'sort_order' => 'integer',
            'kcal' => 'float',
            'protein_g' => 'float',
            'fat_g' => 'float',
            'carbs_g' => 'float',
            'fiber_g' => 'float',
            'sodium_mg' => 'float',
            'portion_g' => 'float',
            'measure_g' => 'float',
            'by_unit' => 'boolean',
            'raw_factor' => 'float',
            'contains' => 'array',
            'label_portion_g' => 'float',
            'is_active' => 'boolean',
        ];
    }

    /** @return BelongsTo<FoodGroup, $this> */
    public function group(): BelongsTo
    {
        return $this->belongsTo(FoodGroup::class, 'food_group_id');
    }

    /** Active foods of the base (TACO and admin), never anyone's own. */
    public function scopeBase(Builder $query): void
    {
        $query->whereNull('owner_user_id')->where('is_active', true);
    }

    /** What a person may pick: the base plus their own active foods. */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        $query->where('is_active', true)
            ->where(fn (Builder $q) => $q->whereNull('owner_user_id')->orWhere('owner_user_id', $user->id));
    }

    public function isOwn(): bool
    {
        return $this->owner_user_id !== null;
    }

    /** @return array{kcal: float, protein_g: float, fat_g: float, carbs_g: float} for $grams of it */
    public function nutrientsFor(float $grams): array
    {
        $f = $grams / 100;

        return [
            'kcal' => $this->kcal * $f,
            'protein_g' => $this->protein_g * $f,
            'fat_g' => $this->fat_g * $f,
            'carbs_g' => $this->carbs_g * $f,
        ];
    }
}
