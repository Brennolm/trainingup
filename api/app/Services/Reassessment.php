<?php

namespace App\Services;

use App\Models\DietPlan;
use App\Models\Questionnaire;
use App\Models\User;
use App\Models\WorkoutPlan;
use App\Support\Settings;

/**
 * SPEC 5.10: a reassessment is suggested (on "Hoje") some weeks after the last generated plan, or
 * when the weight logged since then moved from the weight that plan was made with. Only for people
 * who can generate plans: questionnaire completed and screening clear.
 */
class Reassessment
{
    /**
     * @return array{due: bool, reasons: list<string>, plan_date: ?string, weight_change_kg: ?float}
     */
    public function status(User $user): array
    {
        $none = ['due' => false, 'reasons' => [], 'plan_date' => null, 'weight_change_kg' => null];

        $questionnaire = $user->currentQuestionnaire();
        if ($questionnaire === null || ! $questionnaire->isCompleted() || $questionnaire->isBlocked()) {
            return $none;
        }

        /** @var WorkoutPlan|DietPlan|null $plan the most recent generated plan, workout or diet */
        $plan = collect([
            $user->workoutPlans()->where('source', WorkoutPlan::GENERATED)->latest('id')->first(),
            $user->dietPlans()->where('source', DietPlan::GENERATED)->latest('id')->first(),
        ])->filter()->sortByDesc(fn ($p) => $p->created_at->getTimestamp())->first();
        if ($plan === null) {
            return $none;
        }

        $reasons = [];
        if ($plan->created_at->copy()->addWeeks((int) Settings::get('reassessment.weeks'))->lte(now())) {
            $reasons[] = 'time';
        }

        // Weight the plan was made with (its questionnaire) vs the last weight logged since that day.
        $change = null;
        $planWeight = Questionnaire::whereKey($plan->questionnaire_id)->value('weight_kg');
        $latest = $user->bodyWeights()->whereDate('measured_on', '>=', $plan->created_at->toDateString())
            ->orderByDesc('measured_on')->value('weight_kg');
        if ($planWeight !== null && $latest !== null) {
            $change = round((float) $latest - (float) $planWeight, 1);
            if (abs($change) >= Settings::get('reassessment.weight_change_kg')) {
                $reasons[] = 'weight';
            }
        }

        return [
            'due' => $reasons !== [],
            'reasons' => $reasons,
            'plan_date' => $plan->created_at->toDateString(),
            'weight_change_kg' => $change,
        ];
    }
}
