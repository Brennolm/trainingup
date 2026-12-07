<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** SPEC 5.7/5.5 item 8: cardio done, inside a session or on its own. UUID made by the app. */
#[Fillable(['id', 'workout_session_id', 'performed_on', 'type', 'minutes'])]
class CardioLog extends Model
{
    use HasUuids;

    /** Same types the questionnaire offers, without "tanto faz". */
    public const TYPES = ['walking', 'running', 'cycling', 'elliptical'];

    protected function casts(): array
    {
        return [
            'performed_on' => 'date',
            'minutes' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
