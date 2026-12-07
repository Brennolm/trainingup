<?php

namespace App\Http\Controllers;

use App\Models\Exercise;
use App\Models\SessionSet;
use App\Services\WorkoutLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/** Phase 8.7: load progress per exercise (chart + personal records). Only completed sets count. */
class ExerciseProgressController extends Controller
{
    /** Exercises the person has logged, most recent first (for the picker). */
    public function index(Request $request): JsonResponse
    {
        $rows = SessionSet::query()
            ->join('workout_sessions', 'workout_sessions.id', '=', 'session_sets.workout_session_id')
            ->join('exercises', 'exercises.id', '=', 'session_sets.exercise_id')
            ->where('workout_sessions.user_id', $request->user()->id)
            ->where('session_sets.completed', true)
            ->groupBy('exercises.id', 'exercises.name')
            ->selectRaw('exercises.id, exercises.name, max(workout_sessions.started_at) as last_at, count(distinct workout_sessions.id) as sessions')
            ->orderByDesc('last_at')
            ->get();

        return response()->json(['data' => $rows->map(fn ($r) => [
            'id' => (int) $r->id,
            'name' => $r->name,
            'sessions' => (int) $r->sessions,
            'last_at' => Carbon::parse($r->last_at)->toIso8601String(),
        ])]);
    }

    /** One point per session: heaviest load, best set (load × reps) and volume of the exercise. */
    public function show(Request $request, Exercise $exercise, WorkoutLog $log): JsonResponse
    {
        $user = $request->user();
        $sets = SessionSet::query()
            ->join('workout_sessions', 'workout_sessions.id', '=', 'session_sets.workout_session_id')
            ->where('workout_sessions.user_id', $user->id)
            ->where('session_sets.exercise_id', $exercise->id)
            ->where('session_sets.completed', true)
            ->where('session_sets.reps', '>', 0)
            ->orderBy('workout_sessions.started_at')
            ->get(['session_sets.*', 'workout_sessions.started_at as session_started_at']);

        $points = $sets->groupBy('workout_session_id')->map(function ($group) {
            $heaviest = $group->sortByDesc(fn (SessionSet $s) => [$s->load_kg, $s->reps])->first();
            $best = $group->sortByDesc(fn (SessionSet $s) => [$s->load_kg * $s->reps, $s->load_kg])->first();

            return [
                'session_id' => $group->first()->workout_session_id,
                'date' => Carbon::parse($group->first()->session_started_at)->toIso8601String(),
                'max_load_kg' => (float) $heaviest->load_kg,
                'reps_at_max' => $heaviest->reps,
                'best_set' => ['load_kg' => (float) $best->load_kg, 'reps' => $best->reps],
                'volume_kg' => round($group->sum(fn (SessionSet $s) => (float) $s->load_kg * $s->reps), 2),
            ];
        })->values();

        return response()->json(['data' => [
            'exercise' => ['id' => $exercise->id, 'name' => $exercise->name, 'slug' => $exercise->slug],
            'points' => $points,
            'records' => $log->bests($user, [$exercise->id])[$exercise->id] ?? null,
        ]]);
    }
}
