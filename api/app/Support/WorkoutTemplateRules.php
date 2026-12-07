<?php

namespace App\Support;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Validation of a workout template (SPEC 5.5 item 3), shared by the admin and the initial import.
 * A template has one day per weekly session; each day has 4 to 7 slots in priority order (the
 * time available cuts the list: Settings `exercises.*`). A slot is a movement pattern plus an
 * optional muscle group, required for isolation slots.
 */
class WorkoutTemplateRules
{
    public const FREQUENCIES = [2, 3, 4, 5, 6];

    public const MIN_SLOTS = 4;

    public const MAX_SLOTS = 7;

    /**
     * Validates and returns the days in a canonical shape (so equal content compares equal).
     *
     * @return list<array{name: string, slots: list<array{pattern: string, muscle: ?string}>}>
     *
     * @throws ValidationException
     */
    public static function validate(int $frequency, mixed $days): array
    {
        $validator = Validator::make(['days' => $days], [
            'days' => ['required', 'array', "size:{$frequency}"],
            'days.*.name' => ['required', 'string', 'max:40'],
            'days.*.slots' => ['required', 'array', 'min:'.self::MIN_SLOTS, 'max:'.self::MAX_SLOTS],
            'days.*.slots.*.pattern' => ['required', Rule::in(ExerciseOptions::PATTERNS)],
            'days.*.slots.*.muscle' => ['nullable', Rule::in(ExerciseOptions::MUSCLES)],
        ], [
            'days.size' => __('admin.templates.days_count', ['frequency' => $frequency]),
        ]);

        $validator->after(function ($validator) use ($days) {
            foreach (is_array($days) ? $days : [] as $d => $day) {
                foreach ((array) ($day['slots'] ?? []) as $s => $slot) {
                    if (($slot['pattern'] ?? null) === 'isolation' && empty($slot['muscle'])) {
                        $validator->errors()->add("days.{$d}.slots.{$s}.muscle", __('admin.templates.isolation_muscle'));
                    }
                }
            }
        });
        $validator->validate();

        return array_values(array_map(fn (array $day) => [
            'name' => trim($day['name']),
            'slots' => array_values(array_map(fn (array $slot) => [
                'pattern' => $slot['pattern'],
                'muscle' => $slot['muscle'] ?? null,
            ], $day['slots'])),
        ], $days));
    }
}
