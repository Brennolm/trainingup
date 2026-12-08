<?php

namespace App\Http\Controllers;

use App\Models\BodyMeasurement;
use App\Models\BodyWeight;
use App\Models\MeasurementType;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

/**
 * SPEC 5.8, phase 9: body weight and measurements. Entries are keyed by day, so saving is
 * naturally idempotent: the offline queue (8.6) may send the same day again and the last value
 * wins. Values are metric (SPEC 2.3).
 */
class BodyController extends Controller
{
    /** Same range as the questionnaire (QuestionnaireOptions: 30–300 kg). */
    public const WEIGHT_MIN = 30;

    public const WEIGHT_MAX = 300;

    public const MEASURE_MIN = 10;

    public const MEASURE_MAX = 300;

    /** Every weight, oldest first (one per day: a few hundred rows a year). */
    public function weights(Request $request): JsonResponse
    {
        return response()->json([
            'data' => $request->user()->bodyWeights()->orderBy('measured_on')->get()
                ->map(fn (BodyWeight $w) => $w->toApi()),
        ]);
    }

    /** Saves the weight of a day (creates or replaces). */
    public function saveWeight(Request $request, string $date): JsonResponse
    {
        $this->validateDate($date);
        $data = $request->validate([
            'weight_kg' => ['required', 'numeric', 'between:'.self::WEIGHT_MIN.','.self::WEIGHT_MAX],
        ]);
        $weight = $request->user()->bodyWeights()->whereDate('measured_on', $date)->first()
            ?? $request->user()->bodyWeights()->make(['measured_on' => $date]);
        $weight->fill(['weight_kg' => round((float) $data['weight_kg'], 2)])->save();

        return response()->json(['data' => $weight->toApi()]);
    }

    /** Removes the weight of a day. Removing what is not there is fine (the queue may repeat it). */
    public function destroyWeight(Request $request, string $date): Response
    {
        $this->validateDate($date);
        $request->user()->bodyWeights()->whereDate('measured_on', $date)->delete();

        return response()->noContent();
    }

    /**
     * The measurements offered (active types, plus inactive ones the person has history for) and
     * every day with measurements, oldest first.
     */
    public function measurements(Request $request): JsonResponse
    {
        $rows = $request->user()->bodyMeasurements()->orderBy('measured_on')->get();
        $used = $rows->pluck('measurement_type_id')->unique()->all();
        $types = MeasurementType::where('is_active', true)->orWhereIn('id', $used)->orderBy('sort_order')->get();

        return response()->json(['data' => [
            'types' => $types->map(fn (MeasurementType $t) => $t->toApi()),
            'entries' => self::entries($rows),
        ]]);
    }

    /**
     * Saves the measurements of a day: `values` maps a type id to centimetres; null removes that
     * measurement. Types left out are not touched.
     */
    public function saveMeasurements(Request $request, string $date): JsonResponse
    {
        $this->validateDate($date);
        $data = $request->validate([
            'values' => ['required', 'array', 'min:1'],
            'values.*' => ['nullable', 'numeric', 'between:'.self::MEASURE_MIN.','.self::MEASURE_MAX],
        ]);
        $ids = array_map('intval', array_keys($data['values']));
        $known = MeasurementType::whereIn('id', $ids)->pluck('id')->all();
        if (count($known) !== count(array_unique($ids)) || in_array(0, $ids, true)) {
            throw ValidationException::withMessages(['values' => __('body.unknown_measurement')]);
        }

        $user = $request->user();
        DB::transaction(function () use ($user, $date, $data) {
            foreach ($data['values'] as $typeId => $value) {
                if ($value === null) {
                    $user->bodyMeasurements()->where('measurement_type_id', $typeId)->whereDate('measured_on', $date)->delete();
                } else {
                    $row = $user->bodyMeasurements()->where('measurement_type_id', $typeId)->whereDate('measured_on', $date)->first()
                        ?? $user->bodyMeasurements()->make(['measurement_type_id' => (int) $typeId, 'measured_on' => $date]);
                    $row->fill(['value_cm' => round((float) $value, 1)])->save();
                }
            }
        });

        $day = $user->bodyMeasurements()->whereDate('measured_on', $date)->get();

        return response()->json(['data' => ['date' => $date, 'values' => self::entries($day)[0]['values'] ?? (object) []]]);
    }

    /**
     * @param  iterable<BodyMeasurement>  $rows  ordered by day
     * @return list<array{date: string, values: array<int, float>}>
     */
    public static function entries(iterable $rows): array
    {
        $days = [];
        foreach ($rows as $row) {
            $days[$row->measured_on->toDateString()][$row->measurement_type_id] = $row->value_cm;
        }

        return array_map(
            fn (string $date, array $values) => ['date' => $date, 'values' => $values],
            array_keys($days), $days,
        );
    }

    /** A real calendar day, not in the future (one day of slack for time zones). */
    private function validateDate(string $date): void
    {
        Validator::make(['date' => $date], [
            'date' => ['date_format:Y-m-d', 'after_or_equal:1900-01-01', 'before_or_equal:'.now()->addDay()->toDateString()],
        ])->validate();
    }
}
