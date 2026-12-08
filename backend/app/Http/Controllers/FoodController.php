<?php

namespace App\Http\Controllers;

use App\Http\Resources\FoodResource;
use App\Models\Food;
use App\Models\FoodGroup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/** SPEC 5.4/6.3: the food base as people see it. */
class FoodController extends Controller
{
    /**
     * Every food the person can pick in the manual plan: the active base (TACO + admin) and their
     * own foods. A few hundred rows: the app searches and filters on the device.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        return FoodResource::collection(Food::visibleTo($request->user())->orderBy('name')->get());
    }

    /** Active groups with their foods (questionnaire: "alimentos que não come", by group). */
    public function groups(): JsonResponse
    {
        $groups = FoodGroup::where('is_active', true)->orderBy('sort_order')
            ->with(['foods' => fn ($q) => $q->whereNull('owner_user_id')->where('is_active', true)])->get();

        return response()->json(['data' => $groups->map(fn (FoodGroup $g) => [
            ...$g->toApi(),
            'foods' => $g->foods->map(fn (Food $f) => ['id' => $f->id, 'name' => $f->name, 'contains' => $f->contains]),
        ])]);
    }
}
