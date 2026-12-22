<?php

namespace Database\Seeders;

use App\Enums\ConsentType;
use App\Models\DietPlan;
use App\Models\User;
use App\Models\WorkoutSession;
use App\Services\DietPlanGenerator;
use App\Services\WorkoutPlanGenerator;
use App\Support\LegalConsent;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Local demo account with data, to see Hoje, consistency, reassessment and plan history:
 *   php artisan db:seed --class=DemoSeeder
 * Running it again recreates the account from scratch. Never runs outside the local environment.
 * Needs the exercise and food bases already imported (they are, after the migrations).
 *
 * Sign in with DEMO_EMAIL / DEMO_PASSWORD below (test values, local only).
 */
class DemoSeeder extends Seeder
{
    public const DEMO_EMAIL = 'demo@trainingup.test';

    public const DEMO_PASSWORD = 'demo-treino-2026';

    private const TIMEZONE = 'America/Sao_Paulo';

    public function run(): void
    {
        if (! app()->environment('local')) {
            throw new RuntimeException('DemoSeeder only runs locally.');
        }

        if ($old = User::where('email', self::DEMO_EMAIL)->first()) {
            DB::table('sessions')->where('user_id', $old->id)->delete();
            $old->delete();
        }

        $realNow = now();
        $user = User::create([
            'name' => 'Demo Training Up',
            'email' => self::DEMO_EMAIL,
            'password' => self::DEMO_PASSWORD,
            'birth_date' => '1992-05-10',
        ]);
        $user->forceFill(['email_verified_at' => $realNow->copy()->subWeeks(10)])->save();
        foreach ([...LegalConsent::TYPES, ConsentType::HealthData] as $type) {
            $user->consents()->create([
                'type' => $type,
                'version' => LegalConsent::currentVersion($type),
                'accepted_at' => $realNow->copy()->subWeeks(10),
                'ip_address' => '127.0.0.1',
            ]);
        }

        $q = $user->questionnaires()->create([
            'version' => 1, 'sex' => 'male', 'height_cm' => 178, 'weight_kg' => 84, 'work_activity' => 'sedentary',
            'goal' => 'lose_fat', 'goal_pace' => 'moderate', 'experience' => 'intermediate',
            'training_days' => ['mon', 'wed', 'fri'], 'session_minutes' => 60, 'training_location' => 'gym',
            'equipment' => [], 'injuries' => [], 'wants_cardio' => false, 'cardio_preference' => null,
            'diet_restrictions' => [], 'excluded_foods' => [], 'meals_per_day' => 4, 'diet_split' => 'training_rest',
            'completed_at' => $realNow->copy()->subWeeks(9), 'disclaimer_accepted_at' => $realNow->copy()->subWeeks(9),
        ]);
        $q->healthScreening()->create([
            'answers' => ['par_q' => array_fill(0, 7, false), 'pregnant_or_lactating' => null, 'conditions' => []],
            'result' => 'clear',
        ]);

        // An old pair of plans (history) and the current pair, 5 weeks old: reassessment is due.
        foreach ([9, 5] as $weeksAgo) {
            Carbon::setTestNow($realNow->copy()->subWeeks($weeksAgo));
            app(WorkoutPlanGenerator::class)->generate($q);
            app(DietPlanGenerator::class)->generate($q);
        }
        Carbon::setTestNow();

        // Days as the person lives them (Brasília), not UTC: late at night UTC is already tomorrow.
        $today = Carbon::now(self::TIMEZONE);
        $this->workouts($user, $today);
        $this->mealChecks($user, $today);
        $this->weights($user, $today);
    }

    /** Quick checks on most planned days of the last 6 weeks (and today, if it is a training day). */
    private function workouts(User $user, Carbon $now): void
    {
        $plan = $user->activeWorkoutPlan();
        $days = $plan->days->keyBy('weekday');
        $skip = ['2026-11-13', '2026-11-27', '2026-12-02', '2026-12-18'];
        for ($date = $now->copy()->subWeeks(6)->startOfWeek(); $date->lte($now); $date->addDay()) {
            $weekday = strtolower($date->format('D'));
            $day = $days->get($weekday);
            if (! $day || in_array($date->toDateString(), $skip, true)) {
                continue;
            }
            $start = Carbon::parse($date->toDateString().' 18:00:00', self::TIMEZONE)->utc();
            if ($start->gt(now())) {
                $start = now()->subHour();
            }
            WorkoutSession::create([
                'id' => (string) Str::uuid(),
                'user_id' => $user->id,
                'workout_plan_day_id' => $day->id,
                'name' => $day->name,
                'source' => WorkoutSession::QUICK_CHECK,
                'started_at' => $start,
                'finished_at' => $start->copy()->addMinutes(55),
            ]);
        }
    }

    /** "Comi / não comi" for most meals of the last 10 days. */
    private function mealChecks(User $user, Carbon $now): void
    {
        /** @var DietPlan $plan */
        $plan = $user->activeDietPlan()->load('days.meals');
        $training = $plan->training_weekdays ?? [];
        for ($i = 10; $i >= 0; $i--) {
            $date = $now->copy()->subDays($i);
            $type = count($plan->days) > 1
                ? (in_array(strtolower($date->format('D')), $training, true) ? 'training' : 'rest')
                : 'all';
            $day = $plan->days->firstWhere('day_type', $type) ?? $plan->days->first();
            foreach ($day->meals as $index => $meal) {
                if ($i === 0 && $index >= 2) {
                    break; // today: the day is not over
                }
                $status = ($i + $index) % 5 === 0 ? 'skipped' : 'eaten';
                $user->mealChecks()->create([
                    'checked_on' => $date->toDateString(),
                    'diet_plan_meal_id' => $meal->id,
                    'meal_name' => $meal->name,
                    'status' => $status,
                ]);
            }
        }
    }

    /** Weekly weights from 84 kg down to about 80.4 kg (−3.6 kg since the current plan's answers). */
    private function weights(User $user, Carbon $now): void
    {
        foreach ([84.0, 83.6, 83.1, 82.9, 82.3, 81.8, 81.5, 81.0, 80.7, 80.4] as $i => $kg) {
            $user->bodyWeights()->create([
                'measured_on' => $now->copy()->subWeeks(9 - $i)->toDateString(),
                'weight_kg' => $kg,
            ]);
        }
    }
}
