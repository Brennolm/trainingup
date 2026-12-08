<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/** SPEC 5.8: body weight of one day (at most one per day; saving again replaces it). */
#[Fillable(['measured_on', 'weight_kg'])]
class BodyWeight extends Model
{
    protected function casts(): array
    {
        return [
            'measured_on' => 'date',
            'weight_kg' => 'float',
        ];
    }

    /** @return array{date: string, weight_kg: float} */
    public function toApi(): array
    {
        return ['date' => $this->measured_on->toDateString(), 'weight_kg' => $this->weight_kg];
    }
}
