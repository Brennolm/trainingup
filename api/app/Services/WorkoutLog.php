<?php

namespace App\Services;

use App\Models\SessionSet;
use App\Models\User;
use App\Models\WorkoutSession;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/**
 * Reads of the workout log (SPEC 5.7): "última vez", best marks and personal records. Only
 * completed sets count. Records are computed from the sets (no table of their own), so sessions
 * synced late or out of order (phase 8.6) never leave them stale.
 *
 * Records: the heaviest load lifted for at least one rep (`max_load`) and the biggest load × reps
 * in one set (`best_set`). The first time an exercise is logged sets the mark but is not a record.
 */
class WorkoutLog
{
    /** Completed sets of the user, with the session's start. */
    private function sets(User $user): Builder
    {
        return SessionSet::query()
            ->join('workout_sessions', 'workout_sessions.id', '=', 'session_sets.workout_session_id')
            ->where('workout_sessions.user_id', $user->id)
            ->where('session_sets.completed', true)
            ->where('session_sets.reps', '>', 0);
    }

    /**
     * The sets of the latest session that had each exercise.
     *
     * @param  list<int>  $exerciseIds
     * @return array<int, array{date: string, sets: list<array{load_kg: ?float, reps: int}>}>
     */
    public function lastSets(User $user, array $exerciseIds): array
    {
        if ($exerciseIds === []) {
            return [];
        }
        $latest = $this->sets($user)->whereIn('session_sets.exercise_id', $exerciseIds)
            ->groupBy('session_sets.exercise_id')
            ->selectRaw('session_sets.exercise_id, max(workout_sessions.started_at) as last_at')
            ->pluck('last_at', 'exercise_id');

        $result = [];
        foreach ($latest as $exerciseId => $lastAt) {
            $sets = $this->sets($user)->where('session_sets.exercise_id', $exerciseId)
                ->where('workout_sessions.started_at', $lastAt)
                ->orderBy('session_sets.set_number')
                ->get(['session_sets.load_kg', 'session_sets.reps']);
            $result[(int) $exerciseId] = [
                'date' => Carbon::parse($lastAt)->toIso8601String(),
                'sets' => $sets->map(fn (SessionSet $s) => ['load_kg' => $s->load_kg, 'reps' => $s->reps])->all(),
            ];
        }

        return $result;
    }

    /**
     * Best marks per exercise (sets with a load), optionally only from sessions before a moment.
     *
     * @param  list<int>  $exerciseIds
     * @return array<int, array{max_load: array{load_kg: float, reps: int}, best_set: array{load_kg: float, reps: int}}>
     */
    public function bests(User $user, array $exerciseIds, ?CarbonInterface $before = null, ?string $exceptSession = null): array
    {
        if ($exerciseIds === []) {
            return [];
        }
        $sets = $this->sets($user)->whereIn('session_sets.exercise_id', $exerciseIds)
            ->where('session_sets.load_kg', '>', 0)
            ->when($before, fn ($q) => $q->where('workout_sessions.started_at', '<', $before))
            ->when($exceptSession, fn ($q) => $q->where('workout_sessions.id', '!=', $exceptSession))
            ->get(['session_sets.exercise_id', 'session_sets.load_kg', 'session_sets.reps']);

        $bests = [];
        foreach ($sets->groupBy('exercise_id') as $exerciseId => $group) {
            $heaviest = $group->sortByDesc(fn (SessionSet $s) => [$s->load_kg, $s->reps])->first();
            $biggest = $group->sortByDesc(fn (SessionSet $s) => [$s->load_kg * $s->reps, $s->load_kg])->first();
            $bests[(int) $exerciseId] = [
                'max_load' => ['load_kg' => $heaviest->load_kg, 'reps' => $heaviest->reps],
                'best_set' => ['load_kg' => $biggest->load_kg, 'reps' => $biggest->reps],
            ];
        }

        return $bests;
    }

    /**
     * Personal records set in this session.
     *
     * @return list<array{exercise_id: int, type: string, load_kg: float, reps: int}>
     */
    public function records(WorkoutSession $session): array
    {
        $loaded = $session->sets->filter(fn (SessionSet $s) => $s->completed && $s->reps > 0 && $s->load_kg > 0);
        $previous = $this->bests($session->user, $loaded->pluck('exercise_id')->unique()->values()->all(), $session->started_at, $session->id);

        $records = [];
        foreach ($loaded->groupBy('exercise_id') as $exerciseId => $sets) {
            $before = $previous[$exerciseId] ?? null;
            if ($before === null) {
                continue; // first time: sets the mark, not a record
            }
            $heaviest = $sets->sortByDesc(fn (SessionSet $s) => [$s->load_kg, $s->reps])->first();
            if ($heaviest->load_kg > $before['max_load']['load_kg']) {
                $records[] = ['exercise_id' => (int) $exerciseId, 'type' => 'max_load', 'load_kg' => $heaviest->load_kg, 'reps' => $heaviest->reps];
            }
            $biggest = $sets->sortByDesc(fn (SessionSet $s) => [$s->load_kg * $s->reps, $s->load_kg])->first();
            if ($biggest->load_kg * $biggest->reps > $before['best_set']['load_kg'] * $before['best_set']['reps']) {
                $records[] = ['exercise_id' => (int) $exerciseId, 'type' => 'best_set', 'load_kg' => $biggest->load_kg, 'reps' => $biggest->reps];
            }
        }

        return $records;
    }
}
