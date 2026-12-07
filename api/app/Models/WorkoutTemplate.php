<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One version of a workout template (SPEC 5.5 item 3). Never updated: saving a change creates
 * the next version (see WorkoutTemplate::saveVersion()).
 *
 * @property int $frequency
 * @property string $goal
 * @property int $version
 * @property array<int, array{name: string, slots: list<array{pattern: string, muscle: ?string}>}> $days
 */
class WorkoutTemplate extends Model
{
    protected $fillable = ['frequency', 'goal', 'version', 'days', 'created_by'];

    protected function casts(): array
    {
        return [
            'frequency' => 'integer',
            'version' => 'integer',
            'days' => 'array',
        ];
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** The current (highest) version of every template. */
    public function scopeCurrent(Builder $query): Builder
    {
        return $query->whereIn('id', fn ($q) => $q->selectRaw('max(id)')->from('workout_templates')->groupBy('frequency', 'goal'));
    }

    public static function currentFor(int $frequency, string $goal): ?self
    {
        return self::where(['frequency' => $frequency, 'goal' => $goal])->orderByDesc('version')->first();
    }

    /**
     * Stores $days as the next version, or returns the current one untouched when nothing changed.
     *
     * @return array{0: self, 1: bool} the template and whether a new version was created
     */
    public static function saveVersion(int $frequency, string $goal, array $days, ?User $by): array
    {
        $current = self::currentFor($frequency, $goal);
        if ($current && $current->days === $days) {
            return [$current, false];
        }

        return [self::create([
            'frequency' => $frequency,
            'goal' => $goal,
            'version' => ($current?->version ?? 0) + 1,
            'days' => $days,
            'created_by' => $by?->id,
        ]), true];
    }
}
