<?php

namespace App\Services;

use App\Models\Questionnaire;
use App\Support\Settings;
use Carbon\CarbonInterface;

/**
 * SPEC 5.2: calories and macros, by rules. Every number comes from Settings (editable in the admin).
 *
 * 1. BMR (Mifflin-St Jeor) from sex, weight, height and age. When the BMI is 30 or more it uses the
 *    adjusted weight: the reference weight plus 25% of the excess (fat burns little energy).
 * 2. Activity factor from the work routine and workouts per week; TDEE = BMR × factor.
 * 3. Goal adjustment (lose −15/−20%, maintain 0, gain +5/+10%).
 * 4. Locks: deficit at most 25%; never below the BMR nor 1,500 kcal (men) / 1,200 kcal (women).
 * 5. Protein by goal (g/kg) and fat (g/kg, at least 20% of the kcal) on the reference weight: the
 *    weight at BMI 25 when the BMI is 30 or more. Carbohydrate is the rest.
 * 6. Training/rest split: +10% kcal on training days (via carbohydrate) and the rest days close
 *    the same weekly average. Protein and fat are the same on both.
 *
 * If protein and fat leave no room for carbohydrate (very low calories with a high protein need),
 * fat goes down towards its 20% floor first, and carbohydrate never goes below zero.
 */
class DietCalculator
{
    /** Age used when the birth date is unknown (every account has one; this is a safety net). */
    public const FALLBACK_AGE = 30;

    /**
     * @return array{
     *     bmr: int, activity_factor: float, tdee: int, goal_pct: float, limited_by: ?string,
     *     bmi: float, reference_weight_kg: float, bmr_weight_kg: float, protein_g_per_kg: float,
     *     kcal: int, protein_g: int, fat_g: int, carbs_g: int,
     *     days: array<string, array{kcal: int, protein_g: int, fat_g: int, carbs_g: int}>,
     * }
     */
    public function calculate(Questionnaire $q, ?CarbonInterface $today = null): array
    {
        $weight = (float) $q->weight_kg;
        $height = (float) $q->height_cm;
        $age = $q->user?->birth_date?->diffInYears($today ?? now()) ?? self::FALLBACK_AGE;
        $age = (int) floor($age);

        $heightM = $height / 100;
        $bmi = $weight / ($heightM ** 2);
        $referenceWeight = $bmi >= Settings::get('protein.reference_bmi_threshold')
            ? Settings::get('protein.reference_bmi') * $heightM ** 2
            : $weight;
        $bmrWeight = $referenceWeight + ($weight - $referenceWeight) * Settings::get('bmr.adjusted_excess_pct') / 100;

        // 1–2
        $bmr = Settings::get('bmr.weight_factor') * $bmrWeight + Settings::get('bmr.height_factor') * $height
            - Settings::get('bmr.age_factor') * $age + Settings::get($q->sex === 'male' ? 'bmr.male_offset' : 'bmr.female_offset');
        $factor = Settings::activityFactor($q->work_activity, count($q->training_days ?? []));
        $tdee = $bmr * $factor;

        // 3–4
        $goalPct = $q->goal === 'maintain' ? 0.0 : Settings::get("goal.{$q->goal}.{$q->goal_pace}");
        $target = $tdee * (1 + $goalPct / 100);
        $floors = [
            'max_deficit' => $tdee * (1 - Settings::get('limits.max_deficit_pct') / 100),
            'bmr' => $bmr,
            'min_kcal' => Settings::get($q->sex === 'male' ? 'limits.min_kcal_male' : 'limits.min_kcal_female'),
        ];
        $limitedBy = null;
        foreach ($floors as $name => $floor) {
            if ($target < $floor) {
                $target = $floor;
                $limitedBy = $name;
            }
        }
        $kcal = (int) round($target);

        // 5
        $proteinPerKg = Settings::get("protein.{$q->goal}");
        $protein = (int) round($proteinPerKg * $referenceWeight);
        $fat = (int) round(max(Settings::get('fat.g_per_kg') * $referenceWeight, $kcal * Settings::get('fat.min_pct') / 100 / 9));
        [$fat, $carbs] = $this->rest($kcal, $protein, $fat);

        // 6
        $days = ['all' => ['kcal' => $kcal, 'protein_g' => $protein, 'fat_g' => $fat, 'carbs_g' => $carbs]];
        $trainingDays = count($q->training_days ?? []);
        if ($q->diet_split === 'training_rest' && $trainingDays > 0 && $trainingDays < 7) {
            $trainingKcal = (int) round($kcal * (1 + Settings::get('split.training_day_extra_pct') / 100));
            $restKcal = (int) round((7 * $kcal - $trainingDays * $trainingKcal) / (7 - $trainingDays));
            $days = [
                'training' => ['kcal' => $trainingKcal, 'protein_g' => $protein, 'fat_g' => $fat, 'carbs_g' => $this->carbs($trainingKcal, $protein, $fat)],
                'rest' => ['kcal' => $restKcal, 'protein_g' => $protein, 'fat_g' => $fat, 'carbs_g' => $this->carbs($restKcal, $protein, $fat)],
            ];
        }

        return [
            'bmr' => (int) round($bmr),
            'activity_factor' => $factor,
            'tdee' => (int) round($tdee),
            'goal_pct' => $goalPct,
            'limited_by' => $limitedBy,
            'bmi' => round($bmi, 1),
            'reference_weight_kg' => round($referenceWeight, 1),
            'bmr_weight_kg' => round($bmrWeight, 1),
            'protein_g_per_kg' => $proteinPerKg,
            'kcal' => $kcal,
            'protein_g' => $protein,
            'fat_g' => $fat,
            'carbs_g' => $carbs,
            'days' => $days,
        ];
    }

    /**
     * Fat and carbohydrate once protein is set: carbohydrate is the rest; with no room left, fat
     * goes down towards the 20% floor, and carbohydrate stops at zero.
     *
     * @return array{0: int, 1: int}
     */
    private function rest(int $kcal, int $protein, int $fat): array
    {
        if ($kcal - 4 * $protein - 9 * $fat < 0) {
            $floor = (int) round($kcal * Settings::get('fat.min_pct') / 100 / 9);
            $fat = max($floor, intdiv(max(0, $kcal - 4 * $protein), 9));
        }

        return [$fat, $this->carbs($kcal, $protein, $fat)];
    }

    private function carbs(int $kcal, int $protein, int $fat): int
    {
        return (int) max(0, round(($kcal - 4 * $protein - 9 * $fat) / 4));
    }
}
