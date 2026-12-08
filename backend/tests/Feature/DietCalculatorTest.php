<?php

namespace Tests\Feature;

use App\Models\Questionnaire;
use App\Models\User;
use App\Services\DietCalculator;
use App\Support\Settings;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** SPEC 5.2: calories and macros (phase 10.3), with the locks and the BMI ≥ 30 reference weight. */
class DietCalculatorTest extends TestCase
{
    use RefreshDatabase;

    private CarbonImmutable $today;

    protected function setUp(): void
    {
        parent::setUp();
        $this->today = CarbonImmutable::parse('2026-06-16');
    }

    /** Age 35 on $today. */
    private function q(array $answers = []): Questionnaire
    {
        $user = User::factory()->create(['birth_date' => '1991-06-15']);

        return new Questionnaire([
            'sex' => 'male', 'height_cm' => 180, 'weight_kg' => 80, 'work_activity' => 'sedentary',
            'goal' => 'lose_fat', 'goal_pace' => 'moderate', 'training_days' => ['mon', 'wed', 'fri'],
            'diet_split' => 'single', ...$answers,
        ])->setRelation('user', $user);
    }

    private function calc(array $answers = []): array
    {
        return app(DietCalculator::class)->calculate($this->q($answers), $this->today);
    }

    private function admin(): User
    {
        return User::factory()->create();
    }

    public function test_mifflin_st_jeor_activity_and_goal(): void
    {
        $r = $this->calc();

        // 10×80 + 6.25×180 − 5×35 + 5 = 1755; × 1.375 (sedentary, 3 workouts) = 2413.1; −20% = 1930.5
        $this->assertSame(1755, $r['bmr']);
        $this->assertSame(1.375, $r['activity_factor']);
        $this->assertSame(2413, $r['tdee']);
        $this->assertSame(-20.0, $r['goal_pct']);
        $this->assertNull($r['limited_by']);
        $this->assertSame(1931, $r['kcal']);
        // Protein 2.0 g/kg; fat 0.8 g/kg (above 20% of the kcal); carbohydrate the rest.
        $this->assertSame(160, $r['protein_g']);
        $this->assertSame(64, $r['fat_g']);
        $this->assertSame(179, $r['carbs_g']);
        $this->assertSame(['all' => ['kcal' => 1931, 'protein_g' => 160, 'fat_g' => 64, 'carbs_g' => 179]], $r['days']);
    }

    public function test_women_use_their_offset_and_goals_change_kcal_and_protein(): void
    {
        $r = $this->calc(['sex' => 'female', 'weight_kg' => 60, 'height_cm' => 165, 'goal' => 'gain_muscle', 'goal_pace' => 'light',
            'work_activity' => 'standing', 'training_days' => ['mon', 'tue', 'thu', 'fri']]);

        // 600 + 1031.25 − 175 − 161 = 1295.25; standing 4–5 workouts = 1.725; +5%
        $this->assertSame(1295, $r['bmr']);
        $this->assertSame(1.725, $r['activity_factor']);
        $this->assertSame((int) round(1295.25 * 1.725 * 1.05), $r['kcal']);
        $this->assertSame(108, $r['protein_g']); // 1.8 g/kg

        $maintain = $this->calc(['goal' => 'maintain', 'goal_pace' => null]);
        $this->assertSame(0.0, $maintain['goal_pct']);
        $this->assertSame(2413, $maintain['kcal']);
        $this->assertSame(128, $maintain['protein_g']); // 1.6 g/kg
    }

    public function test_never_below_the_minimum_for_the_sex(): void
    {
        $r = $this->calc(['sex' => 'female', 'weight_kg' => 45, 'height_cm' => 150, 'training_days' => ['mon', 'thu']]);

        // BMR 450 + 937.5 − 175 − 161 = 1051.5; × 1.375 × 0.8 = 1156.7 < 1200
        $this->assertSame(1200, $r['kcal']);
        $this->assertSame('min_kcal', $r['limited_by']);

        $male = $this->calc(['weight_kg' => 50, 'height_cm' => 155]);
        $this->assertSame(1500, $male['kcal']);
        $this->assertSame('min_kcal', $male['limited_by']);
    }

    public function test_deficit_is_capped_and_never_below_the_bmr(): void
    {
        Settings::update(['goal.lose_fat.moderate' => -40], $this->admin());
        $r = $this->calc();
        // 2413.1 × 0.6 = 1447.9, but at most 25% below the TDEE: 1809.8
        $this->assertSame(1810, $r['kcal']);
        $this->assertSame('max_deficit', $r['limited_by']);

        Settings::update(['limits.max_deficit_pct' => 50], $this->admin());
        $r = $this->calc();
        // 50% allowed → 1206.6, but never below the BMR (1755)
        $this->assertSame(1755, $r['kcal']);
        $this->assertSame('bmr', $r['limited_by']);
    }

    public function test_bmi_of_30_or_more_uses_the_weight_at_bmi_25(): void
    {
        $r = $this->calc(['weight_kg' => 120, 'height_cm' => 175]);

        $this->assertSame(39.2, $r['bmi']);
        $this->assertSame(76.6, $r['reference_weight_kg']); // 25 × 1.75²
        $this->assertSame(153, $r['protein_g']); // 2.0 × 76.56
        $this->assertSame(61, $r['fat_g']); // 0.8 × 76.56 (above 20% of the kcal)
        // BMR on the adjusted weight: 76.56 + 25% × (120 − 76.56) = 87.4 kg
        $this->assertSame(87.4, $r['bmr_weight_kg']);
        $this->assertSame(1798, $r['bmr']); // 874.2 + 1093.75 − 175 + 5
        $this->assertSame(1978, $r['kcal']); // 1798 × 1.375 × 0.8

        $below = $this->calc(['weight_kg' => 91, 'height_cm' => 175]); // BMI 29.7
        $this->assertSame(91.0, $below['reference_weight_kg']);
        $this->assertSame(182, $below['protein_g']);
        $this->assertSame(91.0, $below['bmr_weight_kg']);
        $this->assertSame(1834, $below['bmr']); // 910 + 1093.75 − 175 + 5: real weight
    }

    public function test_share_of_the_excess_weight_in_the_bmr_comes_from_the_admin(): void
    {
        Settings::update(['bmr.adjusted_excess_pct' => 100], $this->admin());
        $r = $this->calc(['weight_kg' => 120, 'height_cm' => 175]);

        // 100% of the excess: the real weight again
        $this->assertSame(120.0, $r['bmr_weight_kg']);
        $this->assertSame(2124, $r['bmr']); // 1200 + 1093.75 − 175 + 5
    }

    public function test_fat_has_a_floor_of_20_percent_of_the_kcal(): void
    {
        Settings::update(['fat.g_per_kg' => 0.3], $this->admin());
        $r = $this->calc();

        // 0.3 × 80 = 24 g < 20% × 1931 / 9 = 42.9 g
        $this->assertSame(43, $r['fat_g']);
        $this->assertSame((int) round((1931 - 4 * 160 - 9 * 43) / 4), $r['carbs_g']);
    }

    public function test_carbohydrate_never_goes_negative(): void
    {
        Settings::update(['protein.lose_fat' => 5, 'fat.g_per_kg' => 2], $this->admin());
        $r = $this->calc(['sex' => 'female', 'weight_kg' => 80, 'height_cm' => 160, 'training_days' => ['mon', 'thu']]);

        // BMI 31.25 → reference 64 kg, BMR on 68 kg: 1344 × 1.375 × 0.8 = 1478 kcal; protein 320 g
        // (1280 kcal); fat 128 g would not fit, so it goes down to its 20% floor (33 g) and
        // carbohydrate is zero.
        $this->assertSame(1478, $r['kcal']);
        $this->assertSame(320, $r['protein_g']);
        $this->assertSame(33, $r['fat_g']);
        $this->assertSame(0, $r['carbs_g']);
    }

    public function test_training_and_rest_days_keep_the_weekly_average(): void
    {
        $r = $this->calc(['diet_split' => 'training_rest']);

        $training = $r['days']['training'];
        $rest = $r['days']['rest'];
        $this->assertSame(2124, $training['kcal']); // 1931 × 1.10
        $this->assertSame((int) round((7 * 1931 - 3 * 2124) / 4), $rest['kcal']);
        $this->assertEqualsWithDelta(1931, (3 * $training['kcal'] + 4 * $rest['kcal']) / 7, 1);
        // Same protein and fat; the difference is carbohydrate.
        $this->assertSame([160, 64], [$training['protein_g'], $training['fat_g']]);
        $this->assertSame([160, 64], [$rest['protein_g'], $rest['fat_g']]);
        $this->assertGreaterThan($rest['carbs_g'], $training['carbs_g']);
        $this->assertArrayNotHasKey('all', $r['days']);
    }

    public function test_parameters_come_from_the_admin(): void
    {
        Settings::update(['activity.sedentary.low' => 1.5, 'protein.lose_fat' => 2.2, 'split.training_day_extra_pct' => 20], $this->admin());
        $r = $this->calc(['diet_split' => 'training_rest']);

        $this->assertSame(1.5, $r['activity_factor']);
        $this->assertSame(176, $r['protein_g']);
        $this->assertSame((int) round(round(1755 * 1.5 * 0.8) * 1.2), $r['days']['training']['kcal']);
    }
}
