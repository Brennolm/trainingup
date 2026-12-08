<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** SPEC 5.8: one measurement of one day (at most one per type and day). */
#[Fillable(['measurement_type_id', 'measured_on', 'value_cm'])]
class BodyMeasurement extends Model
{
    protected function casts(): array
    {
        return [
            'measured_on' => 'date',
            'value_cm' => 'float',
        ];
    }

    /** @return BelongsTo<MeasurementType, $this> */
    public function type(): BelongsTo
    {
        return $this->belongsTo(MeasurementType::class, 'measurement_type_id');
    }
}
