<?php

namespace App\Http\Controllers;

use App\Http\Resources\WorkoutPlanResource;
use App\Services\WorkoutPlanGenerator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** SPEC 5.5: workout plans. Viewing and the manual plan arrive in phase 8.4. */
class WorkoutPlanController extends Controller
{
    /**
     * Generates a plan from the current questionnaire ("Gerar meus planos", and later after a
     * reassessment). The previous active plan becomes history.
     */
    public function generate(Request $request, WorkoutPlanGenerator $generator): JsonResponse
    {
        $questionnaire = $request->user()->currentQuestionnaire();

        $refusal = match (true) {
            $questionnaire === null || ! $questionnaire->isCompleted() || ! $questionnaire->isFilled() => 'questionnaire_incomplete',
            $questionnaire->isBlocked() => 'screening_blocked',
            $questionnaire->disclaimer_accepted_at === null => 'disclaimer_required',
            default => null,
        };
        if ($refusal !== null) {
            return response()->json(['message' => __("workout.{$refusal}"), 'code' => $refusal], 409);
        }

        $plan = $generator->generate($questionnaire);

        return (new WorkoutPlanResource($plan->load('template')))->response()->setStatusCode(201);
    }
}
