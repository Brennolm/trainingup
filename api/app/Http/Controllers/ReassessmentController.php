<?php

namespace App\Http\Controllers;

use App\Services\Reassessment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** SPEC 5.10 / 6.4: whether "Hoje" suggests a reassessment, and why. */
class ReassessmentController extends Controller
{
    public function __invoke(Request $request, Reassessment $reassessment): JsonResponse
    {
        return response()->json(['data' => $reassessment->status($request->user())]);
    }
}
