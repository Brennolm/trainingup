<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\Admin\AlertController;
use App\Http\Controllers\Admin\ExerciseController as AdminExerciseController;
use App\Http\Controllers\Admin\FoodController as AdminFoodController;
use App\Http\Controllers\Admin\FoodGroupController;
use App\Http\Controllers\Admin\MealTemplateController;
use App\Http\Controllers\Admin\MeasurementTypeController;
use App\Http\Controllers\Admin\MetricsController;
use App\Http\Controllers\Admin\SettingsController;
use App\Http\Controllers\Admin\UserController as AdminUserController;
use App\Http\Controllers\Admin\WorkoutTemplateController;
use App\Http\Controllers\Auth\EmailVerificationController;
use App\Http\Controllers\Auth\GoogleAccountController;
use App\Http\Controllers\Auth\LoginController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\RegisterController;
use App\Http\Controllers\Auth\TwoFactorChallengeController;
use App\Http\Controllers\BodyController;
use App\Http\Controllers\ConsentController;
use App\Http\Controllers\DietPlanController;
use App\Http\Controllers\ExerciseController;
use App\Http\Controllers\ExerciseMediaController;
use App\Http\Controllers\ExerciseProgressController;
use App\Http\Controllers\FoodController;
use App\Http\Controllers\ImpersonationController;
use App\Http\Controllers\MealCheckController;
use App\Http\Controllers\MeController;
use App\Http\Controllers\MyFoodController;
use App\Http\Controllers\PasswordController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\QuestionnaireController;
use App\Http\Controllers\ReassessmentController;
use App\Http\Controllers\TwoFactorController;
use App\Http\Controllers\WorkoutPlanController;
use App\Http\Controllers\WorkoutSessionController;
use App\Support\QuestionnaireOptions;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => response()->json([
    'status' => 'ok',
    'app' => config('app.name'),
    'time' => now()->toIso8601String(),
]));

// Authentication (Sanctum SPA, cookie session). Rate limiters: AppServiceProvider.
Route::prefix('auth')->group(function () {
    Route::post('register', RegisterController::class)->middleware('throttle:register');
    Route::post('login', [LoginController::class, 'store'])->middleware('throttle:login');
    Route::post('two-factor-challenge', TwoFactorChallengeController::class)->middleware('throttle:two-factor');
    Route::post('forgot-password', [PasswordResetController::class, 'sendLink'])->middleware('throttle:password-email');
    Route::post('reset-password', [PasswordResetController::class, 'reset'])->middleware('throttle:password-reset');

    // Finish a Google sign-up (Google data waits in the session).
    Route::get('google/pending', [GoogleAccountController::class, 'pending']);
    Route::post('google/complete', [GoogleAccountController::class, 'complete'])->middleware('throttle:register');

    Route::middleware('auth:sanctum')->group(function () {
        Route::post('logout', [LoginController::class, 'destroy']);
        Route::post('email/verify', [EmailVerificationController::class, 'verify'])->middleware('throttle:verify-code');
        Route::post('email/resend', [EmailVerificationController::class, 'resend'])->middleware('throttle:resend-code');
    });
});

// Example image of an exercise (public: loaded by <img>, no personal data).
Route::get('/exercise-media/{file}', ExerciseMediaController::class);

// Who is signed in (data: null for guests). Works before e-mail verification so the SPA knows
// where to send the user.
Route::get('/user', MeController::class);

// LGPD rights: available as soon as signed in (even before confirming the e-mail).
Route::middleware('auth:sanctum')->group(function () {
    Route::get('/consents', [ConsentController::class, 'index']);
    Route::post('/consents', [ConsentController::class, 'store']);
    Route::get('/profile/export', [AccountController::class, 'export'])->middleware('throttle:export');
    Route::delete('/profile', [AccountController::class, 'destroy'])->middleware('throttle:two-factor');

    // Leave "Ver como usuário" (the only call allowed while impersonating).
    Route::delete('/admin/impersonation', [ImpersonationController::class, 'destroy']);
});

// Admin panel (SPEC 6.5). Not reachable while impersonating (the request user is not the admin).
Route::middleware(['auth:sanctum', 'verified.email', 'admin'])->prefix('admin')->group(function () {
    Route::get('/metrics', MetricsController::class);
    Route::get('/users', [AdminUserController::class, 'index']);
    Route::post('/users/{user}/impersonate', [AdminUserController::class, 'impersonate'])->middleware('throttle:two-factor');
    Route::get('/impersonation-logs', [AdminUserController::class, 'logs']);
    Route::get('/alerts', [AlertController::class, 'index']);
    Route::post('/alerts/{alert}/resolve', [AlertController::class, 'resolve']);
    Route::get('/settings', [SettingsController::class, 'index']);
    Route::put('/settings', [SettingsController::class, 'update']);
    Route::get('/exercises', [AdminExerciseController::class, 'index']);
    Route::post('/exercises', [AdminExerciseController::class, 'store']);
    Route::put('/exercises/{exercise}', [AdminExerciseController::class, 'update']);
    Route::post('/exercises/{exercise}/image', [AdminExerciseController::class, 'storeImage']);
    Route::delete('/exercises/{exercise}/image', [AdminExerciseController::class, 'destroyImage']);
    Route::get('/measurement-types', [MeasurementTypeController::class, 'index']);
    Route::post('/measurement-types', [MeasurementTypeController::class, 'store']);
    Route::put('/measurement-types/order', [MeasurementTypeController::class, 'order']);
    Route::put('/measurement-types/{type}', [MeasurementTypeController::class, 'update'])->whereNumber('type');
    Route::get('/workout-templates', [WorkoutTemplateController::class, 'index']);
    Route::get('/workout-templates/{frequency}/{goal}/versions', [WorkoutTemplateController::class, 'versions'])
        ->whereIn('frequency', ['2', '3', '4', '5', '6'])->whereIn('goal', QuestionnaireOptions::GOALS);
    Route::put('/workout-templates/{frequency}/{goal}', [WorkoutTemplateController::class, 'update'])
        ->whereIn('frequency', ['2', '3', '4', '5', '6'])->whereIn('goal', QuestionnaireOptions::GOALS);
    Route::get('/foods', [AdminFoodController::class, 'index']);
    Route::post('/foods', [AdminFoodController::class, 'store']);
    Route::put('/foods/{food}', [AdminFoodController::class, 'update']);
    Route::get('/food-groups', [FoodGroupController::class, 'index']);
    Route::post('/food-groups', [FoodGroupController::class, 'store']);
    Route::put('/food-groups/order', [FoodGroupController::class, 'order']);
    Route::put('/food-groups/{group}', [FoodGroupController::class, 'update'])->whereNumber('group');
    Route::get('/meal-templates', [MealTemplateController::class, 'index']);
    Route::get('/meal-templates/{meals}/versions', [MealTemplateController::class, 'versions'])->whereIn('meals', ['3', '4', '5', '6']);
    Route::put('/meal-templates/{meals}', [MealTemplateController::class, 'update'])->whereIn('meals', ['3', '4', '5', '6']);
});

// The app itself: signed in and e-mail confirmed.
Route::middleware(['auth:sanctum', 'verified.email'])->group(function () {
    Route::patch('/profile', [ProfileController::class, 'update']);
    Route::patch('/profile/preferences', [ProfileController::class, 'preferences']);
    Route::put('/profile/password', [PasswordController::class, 'update'])->middleware('throttle:password-reset');
    Route::delete('/auth/google', [GoogleAccountController::class, 'unlink']);

    // Questionnaire and health screening (SPEC 6.3, 5.1).
    Route::get('/questionnaire', [QuestionnaireController::class, 'show']);
    Route::post('/questionnaire/consent', [QuestionnaireController::class, 'consent']);
    Route::post('/questionnaire', [QuestionnaireController::class, 'store']);
    Route::put('/questionnaire/sections/{section}', [QuestionnaireController::class, 'update']);
    Route::post('/questionnaire/complete', [QuestionnaireController::class, 'complete']);

    // Training (SPEC 5.5, 6.4).
    Route::get('/exercises', [ExerciseController::class, 'index']);
    Route::get('/workout-plans', [WorkoutPlanController::class, 'index']);
    Route::get('/workout-plans/current', [WorkoutPlanController::class, 'current']);
    Route::get('/workout-plans/history', [WorkoutPlanController::class, 'history']);
    Route::get('/workout-plans/{plan}', [WorkoutPlanController::class, 'show'])->whereNumber('plan');
    Route::post('/workout-plans/generate', [WorkoutPlanController::class, 'generate']);
    Route::put('/workout-plans/manual', [WorkoutPlanController::class, 'saveManual']);
    Route::post('/workout-plans/{plan}/activate', [WorkoutPlanController::class, 'activate']);
    Route::get('/workout-plan-exercises/{item}/alternatives', [WorkoutPlanController::class, 'alternatives']);
    Route::patch('/workout-plan-exercises/{item}', [WorkoutPlanController::class, 'swap']);

    // Workout log (SPEC 5.7) and history (8.7). Ids are UUIDs made by the app (offline sync).
    Route::get('/workout-sessions', [WorkoutSessionController::class, 'index']);
    Route::get('/workout-sessions/{id}', [WorkoutSessionController::class, 'show'])->whereUuid('id');
    Route::put('/workout-sessions/{id}', [WorkoutSessionController::class, 'store'])->whereUuid('id');
    Route::put('/cardio-logs/{id}', [WorkoutSessionController::class, 'storeCardio'])->whereUuid('id');
    Route::get('/exercise-progress', [ExerciseProgressController::class, 'index']);
    Route::get('/exercise-progress/{exercise}', [ExerciseProgressController::class, 'show']);

    // Body weight and measurements (SPEC 5.8, phase 9), keyed by day: the offline queue may send
    // the same day again safely.
    Route::get('/body-weights', [BodyController::class, 'weights']);
    Route::put('/body-weights/{date}', [BodyController::class, 'saveWeight']);
    Route::delete('/body-weights/{date}', [BodyController::class, 'destroyWeight']);
    Route::get('/body-measurements', [BodyController::class, 'measurements']);
    Route::put('/body-measurements/{date}', [BodyController::class, 'saveMeasurements']);

    // Diet (SPEC 5.2–5.4, 6.4, phase 10).
    Route::get('/foods', [FoodController::class, 'index']);
    Route::get('/food-groups', [FoodController::class, 'groups']);
    Route::get('/my-foods', [MyFoodController::class, 'index']);
    Route::post('/my-foods', [MyFoodController::class, 'store']);
    Route::put('/my-foods/{food}', [MyFoodController::class, 'update']);
    Route::delete('/my-foods/{food}', [MyFoodController::class, 'destroy']);
    Route::get('/diet-plans', [DietPlanController::class, 'index']);
    Route::get('/diet-plans/current', [DietPlanController::class, 'current']);
    Route::get('/diet-plans/targets', [DietPlanController::class, 'targets']);
    Route::get('/diet-plans/history', [DietPlanController::class, 'history']);
    Route::get('/diet-plans/{plan}', [DietPlanController::class, 'show'])->whereNumber('plan');
    Route::post('/diet-plans/generate', [DietPlanController::class, 'generate']);
    Route::put('/diet-plans/manual', [DietPlanController::class, 'saveManual']);
    Route::post('/diet-plans/{plan}/activate', [DietPlanController::class, 'activate']);
    Route::get('/diet-plan-items/{item}/alternatives', [DietPlanController::class, 'alternatives']);
    Route::patch('/diet-plan-items/{item}', [DietPlanController::class, 'swap']);
    // "Comi / não comi", keyed by day and meal (the offline queue may send it again).
    Route::get('/meal-checks', [MealCheckController::class, 'index']);

    // Reassessment (phase 12, SPEC 5.10)
    Route::get('/reassessment', ReassessmentController::class);
    Route::put('/meal-checks/{date}/{meal}', [MealCheckController::class, 'save'])->whereNumber('meal');

    Route::middleware('throttle:two-factor')->group(function () {
        Route::post('/profile/two-factor', [TwoFactorController::class, 'store']);
        Route::post('/profile/two-factor/confirm', [TwoFactorController::class, 'confirm']);
        Route::delete('/profile/two-factor', [TwoFactorController::class, 'destroy']);
        Route::post('/profile/two-factor/recovery-codes', [TwoFactorController::class, 'recoveryCodes']);
    });
});
