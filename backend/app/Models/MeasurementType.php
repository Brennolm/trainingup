<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/** SPEC 5.8: a body measurement the app offers (cintura, braço…), kept by the admin. */
#[Fillable(['slug', 'name', 'sort_order', 'is_active'])]
class MeasurementType extends Model
{
    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    /** @return array{id: int, name: string, is_active: bool} */
    public function toApi(): array
    {
        return ['id' => $this->id, 'name' => $this->name, 'is_active' => $this->is_active];
    }
}
