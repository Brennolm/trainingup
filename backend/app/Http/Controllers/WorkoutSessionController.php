<?php

namespace App\Http\Controllers;

use App\Http\Resources\WorkoutSessionResource;
use App\Models\CardioLog;
use App\Models\User;
use App\Models\WorkoutPlanDay;
use App\Models\WorkoutSession;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * SPEC 5.7, 6.4: logging workouts and cardio, and the history (8.7). Saving is idempotent by the
 * UUID the app made: a session sent again by the offline queue (8.6) is answered with the one
 * already stored, unchanged.
 */
class WorkoutSessionController extends Controller
{
    /** Sessions and cardio in a date range (default: the current month), newest first. */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $from = isset($data['from']) ? Carbon::parse($data['from'])->startOfDay() : now()->startOfMonth();
        $to = isset($data['to']) ? Carbon::parse($data['to'])->endOfDay() : now()->endOfMonth();
        $user = $request->user();

        $sessions = $user->workoutSessions()->with('sets', 'cardio')
            ->whereBetween('started_at', [$from, $to])->orderByDesc('started_at')->get();
        $cardio = $user->cardioLogs()->whereNull('workout_session_id')
            ->whereBetween('performed_on', [$from->toDateString(), $to->toDateString()])->orderByDesc('performed_on')->get();

        return response()->json([
            'data' => [
                'sessions' => $sessions->map(fn (WorkoutSession $s) => (new WorkoutSessionResource($s))->summary()),
                'cardio' => $cardio->map(fn (CardioLog $c) => self::cardio($c)),
            ],
        ]);
    }

    public function show(Request $request, string $id): WorkoutSessionResource
    {
        $session = $request->user()->workoutSessions()->with('sets.exercise', 'cardio')->findOrFail($id);

        return (new WorkoutSessionResource($session))->withRecords();
    }

    /** Stores a finished session (full or quick check), with its sets and cardio. */
    public function store(Request $request, string $id): JsonResponse
    {
        $user = $request->user();
        if ($existing = WorkoutSession::find($id)) {
            abort_unless($existing->user_id === $user->id, 409, __('workout.id_taken'));

            return (new WorkoutSessionResource($existing->load('sets.exercise', 'cardio')))->withRecords()->response();
        }

        $data = $request->validate([
            'source' => ['required', Rule::in([WorkoutSession::FULL, WorkoutSession::QUICK_CHECK])],
            'workout_plan_day_id' => ['nullable', 'integer'],
            'name' => ['nullable', 'string', 'max:40'],
            'started_at' => ['required', 'date', 'before_or_equal:'.now()->addMinutes(10)->toIso8601String()],
            'finished_at' => ['required', 'date', 'after_or_equal:started_at', 'before_or_equal:'.now()->addMinutes(10)->toIso8601String()],
            'notes' => ['nullable', 'string', 'max:1000'],
            'exercises' => [Rule::requiredIf($request->input('source') === WorkoutSession::FULL), 'array', 'max:20'],
            'exercises.*.exercise_id' => ['required', 'integer', 'exists:exercises,id'],
            'exercises.*.sets' => ['required', 'array', 'min:1', 'max:20'],
            'exercises.*.sets.*.load_kg' => ['nullable', 'numeric', 'between:0,1000'],
            'exercises.*.sets.*.reps' => ['required', 'integer', 'between:0,200'],
            'exercises.*.sets.*.completed' => ['required', 'boolean'],
            'cardio' => ['nullable', 'array'],
            'cardio.type' => ['required_with:cardio', Rule::in(CardioLog::TYPES)],
            'cardio.minutes' => ['required_with:cardio', 'integer', 'between:1,600'],
        ]);

        $session = DB::transaction(function () use ($user, $id, $data) {
            $day = $this->ownDay($user, $data['workout_plan_day_id'] ?? null);
            $session = $user->workoutSessions()->create([
                'id' => $id,
                'workout_plan_day_id' => $day?->id,
                'name' => $data['name'] ?? $day?->name,
                'source' => $data['source'],
                'started_at' => Carbon::parse($data['started_at']),
                'finished_at' => Carbon::parse($data['finished_at']),
                'notes' => $data['notes'] ?? null,
            ]);
            if ($data['source'] === WorkoutSession::FULL) {
                foreach (array_values($data['exercises']) as $position => $exercise) {
                    foreach (array_values($exercise['sets']) as $number => $set) {
                        $session->sets()->create([
                            'exercise_id' => $exercise['exercise_id'],
                            'exercise_position' => $position,
                            'set_number' => $number + 1,
                            'load_kg' => $set['load_kg'] ?? null,
                            'reps' => $set['reps'],
                            'completed' => $set['completed'],
                        ]);
                    }
                }
            }
            if (! empty($data['cardio'])) {
                $user->cardioLogs()->create([
                    'workout_session_id' => $session->id,
                    'performed_on' => $session->started_at->toDateString(),
                    'type' => $data['cardio']['type'],
                    'minutes' => $data['cardio']['minutes'],
                ]);
            }

            return $session;
        });

        return (new WorkoutSessionResource($session->load('sets.exercise', 'cardio')))->withRecords()->response()->setStatusCode(201);
    }

    /** Cardio on its own (a cardio day of the plan), idempotent like sessions. */
    public function storeCardio(Request $request, string $id): JsonResponse
    {
        $user = $request->user();
        if ($existing = CardioLog::find($id)) {
            abort_unless($existing->user_id === $user->id, 409, __('workout.id_taken'));

            return response()->json(['data' => self::cardio($existing)]);
        }

        $data = $request->validate([
            'performed_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.now()->addDay()->toDateString()],
            'type' => ['required', Rule::in(CardioLog::TYPES)],
            'minutes' => ['required', 'integer', 'between:1,600'],
        ]);
        $log = $user->cardioLogs()->create(['id' => $id, ...$data]);

        return response()->json(['data' => self::cardio($log)], 201);
    }

    /** @return array{id: string, performed_on: string, type: string, minutes: int} */
    public static function cardio(CardioLog $log): array
    {
        return [
            'id' => $log->id,
            'performed_on' => $log->performed_on->toDateString(),
            'type' => $log->type,
            'minutes' => $log->minutes,
        ];
    }

    /** A day of one of the person's plans; anything else (removed, someone else's) is dropped. */
    private function ownDay(User $user, ?int $dayId): ?WorkoutPlanDay
    {
        return $dayId === null ? null : WorkoutPlanDay::whereKey($dayId)
            ->whereHas('plan', fn ($q) => $q->where('user_id', $user->id))->first();
    }
}
