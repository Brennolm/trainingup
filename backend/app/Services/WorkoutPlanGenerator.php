<?php

namespace App\Services;

use App\Models\Exercise;
use App\Models\Questionnaire;
use App\Models\WorkoutPlan;
use App\Models\WorkoutTemplate;
use App\Support\ExerciseOptions;
use App\Support\QuestionnaireOptions;
use App\Support\Settings;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * SPEC 5.5: builds the workout plan from the questionnaire, by rules (no AI).
 *
 * 1. Template: the current version for the number of training days and the goal.
 * 2. Exercises the person can do: active, level up to their experience, every piece of equipment
 *    available at the location (fixed items + the ones they ticked), no contraindication for the
 *    injuries they reported.
 * 3. Each day walks its slots in priority order until it has the number of exercises allowed by
 *    the session time (`exercises.{minutes}`). A slot takes the least used exercise of the plan
 *    with its pattern and muscle (so A and B vary); with none, a compound slot takes another
 *    muscle of the pattern; otherwise the slot is skipped and the next one fills the place.
 * 4. Sets by level (compounds get the top of the range, isolation and core the bottom), reps by
 *    goal (whole range), rest by pattern (compounds rest longer when gaining muscle).
 * 5. Cardio (if wanted): sessions and minutes by goal, preferably on days without weights.
 */
class WorkoutPlanGenerator
{
    /** Cardio intensity by goal (approved by Brenno). */
    public const CARDIO_INTENSITY = ['lose_fat' => 'moderate', 'maintain' => 'moderate', 'gain_muscle' => 'light'];

    /** Cardio type when the person has no preference ("tanto faz"). */
    public const DEFAULT_CARDIO = 'walking';

    /** Saves a new active plan for the questionnaire's owner; the previous one becomes history. */
    public function generate(Questionnaire $questionnaire): WorkoutPlan
    {
        $built = $this->build($questionnaire);

        return DB::transaction(function () use ($questionnaire, $built) {
            $user = $questionnaire->user;
            $user->workoutPlans()->where('is_active', true)->update(['is_active' => false]);

            $plan = $user->workoutPlans()->create([
                'source' => WorkoutPlan::GENERATED,
                'is_active' => true,
                'questionnaire_id' => $questionnaire->id,
                'workout_template_id' => $built['template']->id,
                'cardio' => $built['cardio'],
            ]);
            foreach ($built['days'] as $position => $day) {
                $planDay = $plan->days()->create([
                    'position' => $position,
                    'name' => $day['name'],
                    'weekday' => $day['weekday'],
                ]);
                foreach ($day['exercises'] as $order => $item) {
                    $planDay->exercises()->create([
                        'exercise_id' => $item['exercise']->id,
                        'position' => $order,
                        ...collect($item)->only(['sets', 'reps_min', 'reps_max', 'rest_seconds'])->all(),
                    ]);
                }
            }

            return $plan->load('days.exercises.exercise');
        });
    }

    /**
     * The plan without saving it.
     *
     * @return array{
     *     template: WorkoutTemplate,
     *     days: list<array{name: string, weekday: string, exercises: list<array{exercise: Exercise, sets: int, reps_min: int, reps_max: int, rest_seconds: int}>}>,
     *     cardio: array{type: string, sessions: int, minutes: int, intensity: string, days: list<string>}|null,
     * }
     */
    public function build(Questionnaire $q): array
    {
        $trainingDays = array_values(array_intersect(QuestionnaireOptions::WEEKDAYS, $q->training_days));
        $template = WorkoutTemplate::currentFor(count($trainingDays), $q->goal)
            ?? throw new RuntimeException("No workout template for {$q->goal} ".count($trainingDays).'×.');

        $candidates = $this->availableExercises($q);
        $perSession = (int) Settings::get('exercises.'.min(75, $q->session_minutes));
        $used = [];

        $days = [];
        foreach ($template->days as $i => $templateDay) {
            $picked = [];
            // Second pass only for a day left empty (e.g. pulling at home with body weight only):
            // any muscle of each slot's pattern, so the day still has something to do.
            foreach ([false, true] as $anyMuscle) {
                if ($picked !== []) {
                    break;
                }
                foreach ($templateDay['slots'] as $slot) {
                    if (count($picked) >= $perSession) {
                        break;
                    }
                    $exercise = $this->pick($candidates, $slot, $used, array_keys($picked), $anyMuscle);
                    if ($exercise !== null) {
                        $picked[$exercise->id] = $exercise;
                        $used[$exercise->id] = ($used[$exercise->id] ?? 0) + 1;
                    }
                }
            }
            $days[] = [
                'name' => $templateDay['name'],
                'weekday' => $trainingDays[$i],
                'exercises' => array_map(fn (Exercise $e) => $this->prescription($e, $q), array_values($picked)),
            ];
        }

        return ['template' => $template, 'days' => $days, 'cardio' => $this->cardio($q, $trainingDays)];
    }

    /** @return Collection<int, Exercise> */
    private function availableExercises(Questionnaire $q): Collection
    {
        $equipment = [...ExerciseOptions::LOCATION_EQUIPMENT[$q->training_location]['always'], ...($q->equipment ?? [])];
        $maxLevel = array_search($q->experience, ExerciseOptions::LEVELS, true);
        $injuries = $q->injuries ?? [];

        return Exercise::active()->orderBy('id')->get()->filter(fn (Exercise $e) => array_search($e->level, ExerciseOptions::LEVELS, true) <= $maxLevel
            && array_diff($e->equipment, $equipment) === []
            && array_intersect($e->contraindications, $injuries) === []
        )->values();
    }

    /**
     * @param  Collection<int, Exercise>  $candidates
     * @param  array{pattern: string, muscle: ?string}  $slot
     * @param  array<int, int>  $used  times each exercise is already in the plan
     * @param  list<int>  $exclude  exercises already in this day
     * @param  bool  $anyMuscle  last resort for a day that would be empty
     */
    private function pick(Collection $candidates, array $slot, array $used, array $exclude, bool $anyMuscle = false): ?Exercise
    {
        $ofPattern = $candidates->filter(fn (Exercise $e) => $e->movement_pattern === $slot['pattern'] && ! in_array($e->id, $exclude, true));
        $matches = $slot['muscle'] === null ? $ofPattern : $ofPattern->where('primary_muscle', $slot['muscle']);
        // A compound may hit another muscle of the same pattern (dips for bench press). Isolation and
        // core are their muscle: a chest fly never stands in for a leg extension.
        if ($matches->isEmpty() && ($anyMuscle || ExerciseOptions::isCompound($slot['pattern']))) {
            $matches = $ofPattern;
        }

        // Least used first; ties keep the catalog order (stable sort).
        return $matches->sortBy(fn (Exercise $e) => $used[$e->id] ?? 0)->first();
    }

    /** @return array{exercise: Exercise, sets: int, reps_min: int, reps_max: int, rest_seconds: int} */
    private function prescription(Exercise $exercise, Questionnaire $q): array
    {
        $compound = ExerciseOptions::isCompound($exercise->movement_pattern);

        return [
            'exercise' => $exercise,
            'sets' => (int) Settings::get("sets.{$q->experience}.".($compound ? 'max' : 'min')),
            'reps_min' => (int) Settings::get("reps.{$q->goal}.min"),
            'reps_max' => (int) Settings::get("reps.{$q->goal}.max"),
            'rest_seconds' => (int) match (true) {
                ! $compound => Settings::get('rest.isolation'),
                $q->goal === 'gain_muscle' => Settings::get('rest.compound.max'),
                default => Settings::get('rest.compound.min'),
            },
        ];
    }

    /**
     * @param  list<string>  $trainingDays
     * @return array{type: string, sessions: int, minutes: int, intensity: string, days: list<string>}|null
     */
    private function cardio(Questionnaire $q, array $trainingDays): ?array
    {
        if (! $q->wants_cardio) {
            return null;
        }
        $sessions = (int) Settings::get("cardio.{$q->goal}.sessions");
        // Days without weights first, then training days; each in week order.
        $restDays = array_values(array_diff(QuestionnaireOptions::WEEKDAYS, $trainingDays));
        $days = array_slice([...$restDays, ...$trainingDays], 0, $sessions);

        return [
            'type' => $q->cardio_preference === 'any' ? self::DEFAULT_CARDIO : $q->cardio_preference,
            'sessions' => $sessions,
            'minutes' => (int) Settings::get("cardio.{$q->goal}.minutes"),
            'intensity' => self::CARDIO_INTENSITY[$q->goal],
            'days' => array_values(array_intersect(QuestionnaireOptions::WEEKDAYS, $days)),
        ];
    }
}
