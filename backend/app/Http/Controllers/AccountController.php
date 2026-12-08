<?php

namespace App\Http\Controllers;

use App\Models\AdminImpersonationLog;
use App\Models\BodyMeasurement;
use App\Models\BodyWeight;
use App\Models\CardioLog;
use App\Models\Consent;
use App\Models\DietPlan;
use App\Models\DietPlanDay;
use App\Models\DietPlanItem;
use App\Models\DietPlanMeal;
use App\Models\Food;
use App\Models\HealthScreeningRectification;
use App\Models\MealCheck;
use App\Models\Questionnaire;
use App\Models\SessionSet;
use App\Models\WorkoutPlan;
use App\Models\WorkoutPlanDay;
use App\Models\WorkoutPlanExercise;
use App\Models\WorkoutSession;
use App\Services\TwoFactorService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** LGPD rights (SPEC 2.6): export my data and delete my account. */
class AccountController extends Controller
{
    /**
     * Everything stored about the user, as a JSON download. Each new phase that stores personal
     * data (questionnaire, plans, workout logs…) adds its section here.
     */
    public function export(Request $request): JsonResponse
    {
        $user = $request->user()->load(['plan', 'consents']);

        $data = [
            'exported_at' => now()->toIso8601String(),
            'account' => [
                'name' => $user->name,
                'email' => $user->email,
                'birth_date' => $user->birth_date?->toDateString(),
                'created_at' => $user->created_at?->toIso8601String(),
                'email_verified_at' => $user->email_verified_at?->toIso8601String(),
                'plan' => $user->plan?->slug,
                'google_linked' => $user->google_id !== null,
                'two_factor_enabled' => $user->hasTwoFactorEnabled(),
            ],
            'preferences' => [
                'theme' => $user->theme->value,
                'weight_unit' => $user->weight_unit->value,
                'length_unit' => $user->length_unit->value,
                'locale' => $user->locale,
            ],
            'consents' => $user->consents->sortBy('accepted_at')->values()->map(fn (Consent $c) => [
                'type' => $c->type->value,
                'version' => $c->version,
                'accepted_at' => $c->accepted_at->toIso8601String(),
                'ip_address' => $c->ip_address,
                'user_agent' => $c->user_agent,
            ]),
            // Read-only support accesses to this account (Política de Privacidade).
            'support_access' => AdminImpersonationLog::where('user_id', $user->id)->orderBy('started_at')->get()
                ->map(fn (AdminImpersonationLog $l) => [
                    'reason' => $l->reason,
                    'started_at' => $l->started_at->toIso8601String(),
                    'ended_at' => $l->ended_at?->toIso8601String(),
                ]),
            // Every version, with the health screening and its rectification history.
            'questionnaires' => $user->questionnaires()
                ->with('healthScreening.rectifications')
                ->orderBy('version')
                ->get()
                ->map(fn (Questionnaire $q) => [
                    'version' => $q->version,
                    ...$q->only(Questionnaire::ANSWER_FIELDS),
                    'health_screening' => $q->healthScreening ? [
                        'answers' => $q->healthScreening->answers,
                        'result' => $q->healthScreening->result,
                        'rectifications' => $q->healthScreening->rectifications->map(fn (HealthScreeningRectification $r) => [
                            'confirmed_at' => $r->confirmed_at->toIso8601String(),
                            'previous_answers' => $r->previous_answers,
                            'new_answers' => $r->new_answers,
                            'previous_result' => $r->previous_result,
                            'new_result' => $r->new_result,
                            'ip_address' => $r->ip_address,
                        ]),
                    ] : null,
                    'disclaimer_accepted_at' => $q->disclaimer_accepted_at?->toIso8601String(),
                    'completed_at' => $q->completed_at?->toIso8601String(),
                    'created_at' => $q->created_at?->toIso8601String(),
                    'updated_at' => $q->updated_at?->toIso8601String(),
                ]),
            // Every workout plan (active and history), with the exercises by name.
            'workout_plans' => $user->workoutPlans()->with('days.exercises.exercise', 'template')->orderBy('id')->get()
                ->map(fn (WorkoutPlan $p) => [
                    'source' => $p->source,
                    'is_active' => $p->is_active,
                    'template_version' => $p->template?->version,
                    'cardio' => $p->cardio,
                    'days' => $p->days->map(fn (WorkoutPlanDay $d) => [
                        'name' => $d->name,
                        'weekday' => $d->weekday,
                        'exercises' => $d->exercises->map(fn (WorkoutPlanExercise $e) => [
                            'exercise' => $e->exercise->name,
                            ...$e->only(['sets', 'reps_min', 'reps_max', 'rest_seconds']),
                        ]),
                    ]),
                    'created_at' => $p->created_at?->toIso8601String(),
                ]),
            // Logged workouts with every set, and cardio (inside a session or on its own).
            'workout_sessions' => $user->workoutSessions()->with('sets.exercise')->orderBy('started_at')->get()
                ->map(fn (WorkoutSession $s) => [
                    'id' => $s->id,
                    'name' => $s->name,
                    'source' => $s->source,
                    'started_at' => $s->started_at->toIso8601String(),
                    'finished_at' => $s->finished_at->toIso8601String(),
                    'notes' => $s->notes,
                    'sets' => $s->sets->map(fn (SessionSet $set) => [
                        'exercise' => $set->exercise->name,
                        ...$set->only(['set_number', 'load_kg', 'reps', 'completed']),
                    ]),
                ]),
            'cardio_logs' => $user->cardioLogs()->orderBy('performed_on')->get()
                ->map(fn (CardioLog $c) => [
                    ...WorkoutSessionController::cardio($c),
                    'workout_session_id' => $c->workout_session_id,
                ]),
            // Body weight and measurements (phase 9), metric, by day.
            'body_weights' => $user->bodyWeights()->orderBy('measured_on')->get()
                ->map(fn (BodyWeight $w) => $w->toApi()),
            'body_measurements' => $user->bodyMeasurements()->with('type')->orderBy('measured_on')->get()
                ->map(fn (BodyMeasurement $m) => [
                    'date' => $m->measured_on->toDateString(),
                    'measurement' => $m->type->name,
                    'value_cm' => $m->value_cm,
                ]),
            // Diet (phase 10): every plan with its meals, the person's own foods and the meal checks.
            'diet_plans' => $user->dietPlans()->with('days.meals.items.food', 'template')->orderBy('id')->get()
                ->map(fn (DietPlan $p) => [
                    'source' => $p->source,
                    'is_active' => $p->is_active,
                    'template_version' => $p->template?->version,
                    'calculation' => $p->calculation,
                    'training_weekdays' => $p->training_weekdays,
                    'days' => $p->days->map(fn (DietPlanDay $d) => [
                        'day_type' => $d->day_type,
                        'targets' => $d->only(['target_kcal', 'target_protein_g', 'target_fat_g', 'target_carbs_g']),
                        'meals' => $d->meals->map(fn (DietPlanMeal $m) => [
                            'name' => $m->name,
                            'items' => $m->items->map(fn (DietPlanItem $i) => ['food' => $i->food->name, 'grams' => $i->grams]),
                        ]),
                    ]),
                    'created_at' => $p->created_at?->toIso8601String(),
                ]),
            'own_foods' => $user->ownFoods()->orderBy('id')->get()->map(fn (Food $f) => [
                ...$f->only(['name', 'label_portion_g', 'kcal', 'protein_g', 'fat_g', 'carbs_g', 'fiber_g', 'sodium_mg', 'is_active']),
                'per' => '100 g',
            ]),
            'meal_checks' => $user->mealChecks()->orderBy('checked_on')->orderBy('id')->get()
                ->map(fn (MealCheck $c) => $c->toApi()),
        ];

        $filename = 'training-up-meus-dados-'.now()->format('Y-m-d').'.json';

        return response()->json($data, 200, [
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    /**
     * Deletes the account and everything linked to it, right away (docs/DECISIONS.md).
     * Confirmation: current password (or the word EXCLUIR for Google-only accounts) + 2FA code if on.
     */
    public function destroy(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        $user = $request->user();

        $request->validate([
            'password' => $user->password !== null ? ['required', 'string', 'current_password:web'] : ['nullable'],
            'confirmation' => $user->password === null
                ? ['required', 'string', Rule::in([config('trainingup.delete_confirmation_word')])]
                : ['nullable'],
            'code' => $user->hasTwoFactorEnabled() ? ['required', 'string'] : ['nullable'],
        ], [
            'confirmation.in' => __('account.delete.confirmation'),
            'confirmation.required' => __('account.delete.confirmation'),
        ]);

        if ($user->hasTwoFactorEnabled() && ! $twoFactor->verifyAny($user, $request->string('code'))) {
            throw ValidationException::withMessages(['code' => __('auth.two_factor.invalid')]);
        }

        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        DB::transaction(function () use ($user) {
            // Other devices' sessions and API tokens; consents, codes and questionnaires (with the
            // health screenings and rectifications) go by ON DELETE CASCADE.
            DB::table('sessions')->where('user_id', $user->id)->delete();
            DB::table('password_reset_tokens')->where('email', $user->email)->delete();
            $user->tokens()->delete();
            $user->delete();
        });
        Cache::forget('two-factor-last:'.$user->id);

        return response()->json(['message' => __('account.delete.done')]);
    }
}
