<?php

namespace App\Services;

use App\Models\Food;

/**
 * SPEC 5.3 items 6–7: real-life quantities and swaps.
 *
 * Rounding: foods counted by unit go to whole measures (1 egg, 2 slices, at least one); other
 * foods go to multiples of 10 g, or of 5 g under 30 g (oil, nuts), at least 5 g.
 */
class DietPortions
{
    public static function round(Food $food, float $grams, ?float $max = null): float
    {
        if ($food->by_unit && $food->measure_g > 0) {
            $units = max(1, (int) round($grams / $food->measure_g));
            if ($max !== null) {
                $units = min($units, max(1, (int) floor($max / $food->measure_g + 1e-9)));
            }

            return round($units * $food->measure_g, 1);
        }
        $rounded = $grams < 30 ? max(5, round($grams / 5) * 5) : round($grams / 10) * 10;
        if ($max !== null && $rounded > $max) {
            $rounded = $max >= 30 ? floor($max / 10) * 10 : max(5, floor($max / 5) * 5);
        }

        return (float) $rounded;
    }

    /** Item 7: the quantity of $to with the same calories as $grams of $from, rounded. */
    public static function equivalent(Food $from, float $grams, Food $to): float
    {
        if ($from->kcal <= 0 || $to->kcal <= 0) {
            return self::round($to, $grams);
        }

        return self::round($to, $grams * $from->kcal / $to->kcal);
    }
}
