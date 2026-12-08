<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * SPEC 5.3: an equivalence group (swaps stay inside it). `role` tells the generator how to size
 * the group's food in a meal: carb fills the calories, protein meets the protein target, fixed is
 * one reference portion.
 */
#[Fillable(['slug', 'name', 'role', 'sort_order', 'is_active'])]
class FoodGroup extends Model
{
    public const ROLES = ['carb', 'protein', 'fixed'];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    /** @return HasMany<Food, $this> */
    public function foods(): HasMany
    {
        return $this->hasMany(Food::class)->orderBy('sort_order')->orderBy('id');
    }

    /** @return array{id: int, slug: string, name: string, role: string, is_active: bool} */
    public function toApi(): array
    {
        return $this->only(['id', 'slug', 'name', 'role', 'is_active']);
    }
}
