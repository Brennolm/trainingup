<?php

namespace Tests\Feature;

use App\Models\Exercise;
use App\Models\Questionnaire;
use App\Models\User;
use App\Models\WorkoutTemplate;
use App\Services\ExerciseImporter;
use App\Services\WorkoutPlanGenerator;
use App\Support\ExerciseOptions;
use App\Support\QuestionnaireOptions;
use App\Support\Settings;
use App\Support\WorkoutTemplateRules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** SPEC 5.5 / phase 8.3: plan generation by frequency, time, equipment, injuries and level. */
class WorkoutPlanGeneratorTest extends TestCase
{
    use RefreshDatabase;

    private const ALL_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

    /** The real exercise base and initial templates. */
    private function seedCatalog(): void
    {
        app(ExerciseImporter::class)->import(database_path('data/exercises.csv'));
        $templates = json_decode((string) file_get_contents(database_path('data/workout-templates.json')), true);
        foreach ($templates as $t) {
            WorkoutTemplate::saveVersion($t['frequency'], $t['goal'], WorkoutTemplateRules::validate($t['frequency'], $t['days']), null);
        }
    }

    private function questionnaire(array $answers = []): Questionnaire
    {
        return User::factory()->create()->questionnaires()->create([
            'version' => 1,
            'sex' => 'male', 'height_cm' => 178, 'weight_kg' => 80, 'work_activity' => 'sedentary',
            'goal' => 'gain_muscle', 'goal_pace' => 'light',
            'experience' => 'advanced', 'training_days' => ['mon', 'wed', 'fri'], 'session_minutes' => 75,
            'training_location' => 'gym', 'equipment' => [], 'injuries' => [],
            'wants_cardio' => false, 'cardio_preference' => null,
            'diet_restrictions' => [], 'meals_per_day' => 4, 'diet_split' => 'single',
            'completed_at' => now(), 'disclaimer_accepted_at' => now(),
            ...$answers,
        ]);
    }

    private function build(array $answers = []): array
    {
        return app(WorkoutPlanGenerator::class)->build($this->questionnaire($answers));
    }

    /** @return list<Exercise> every exercise of the plan */
    private function exercises(array $plan): array
    {
        return collect($plan['days'])->flatMap(fn ($d) => array_column($d['exercises'], 'exercise'))->all();
    }

    private function exercise(string $slug, string $pattern, ?string $muscle = 'chest', array $extra = []): Exercise
    {
        return Exercise::create([
            'slug' => $slug, 'name' => ucfirst($slug), 'primary_muscle' => $muscle ?? 'chest', 'secondary_muscles' => [],
            'movement_pattern' => $pattern, 'equipment' => [], 'level' => 'beginner', 'contraindications' => [],
            ...$extra,
        ]);
    }

    private function template(array $slotsA, ?array $slotsB = null, string $goal = 'gain_muscle'): void
    {
        $slot = fn ($s) => ['pattern' => $s[0], 'muscle' => $s[1] ?? null];
        WorkoutTemplate::saveVersion(2, $goal, [
            ['name' => 'A', 'slots' => array_map($slot, $slotsA)],
            ['name' => 'B', 'slots' => array_map($slot, $slotsB ?? $slotsA)],
        ], null);
    }

    public function test_every_frequency_and_goal_gets_its_split_on_the_chosen_weekdays(): void
    {
        $this->seedCatalog();

        foreach (WorkoutTemplateRules::FREQUENCIES as $frequency) {
            foreach (QuestionnaireOptions::GOALS as $goal) {
                $days = array_slice(['sat', 'mon', 'tue', 'wed', 'thu', 'fri'], 0, $frequency);
                $plan = $this->build(['training_days' => $days, 'goal' => $goal]);
                $label = "{$frequency}× {$goal}";

                $this->assertSame(WorkoutTemplate::currentFor($frequency, $goal)->id, $plan['template']->id, $label);
                $this->assertCount($frequency, $plan['days'], $label);
                // Week order, whatever order the days came in.
                $this->assertSame(array_values(array_intersect(QuestionnaireOptions::WEEKDAYS, $days)), array_column($plan['days'], 'weekday'), $label);
                $this->assertSame(array_column($plan['template']->days, 'name'), array_column($plan['days'], 'name'), $label);
                foreach ($plan['days'] as $day) {
                    $ids = array_map(fn ($i) => $i['exercise']->id, $day['exercises']);
                    $this->assertCount(7, $ids, "{$label} {$day['name']}");
                    $this->assertSame($ids, array_unique($ids), "{$label} {$day['name']}: repeated exercise");
                }
            }
        }
    }

    public function test_session_time_sets_the_number_of_exercises(): void
    {
        $this->seedCatalog();

        foreach ([30 => 4, 45 => 5, 60 => 6, 75 => 7] as $minutes => $count) {
            foreach ($this->build(['session_minutes' => $minutes])['days'] as $day) {
                $this->assertCount($count, $day['exercises'], "{$minutes} min");
            }
        }

        Settings::update(['exercises.30' => 3], User::factory()->create());
        $this->assertCount(3, $this->build(['session_minutes' => 30])['days'][0]['exercises']);
    }

    public function test_only_exercises_with_the_equipment_of_the_location(): void
    {
        $this->seedCatalog();
        $cases = [
            ['home', [], []],
            ['home', ['dumbbell', 'bench'], ['dumbbell', 'bench']],
            ['home', ['band', 'pull_up_bar'], ['band', 'pull_up_bar']],
            ['building_gym', [], ['dumbbell', 'bench']],
            ['building_gym', ['cable', 'machine'], ['dumbbell', 'bench', 'cable', 'machine']],
        ];

        foreach ($cases as [$location, $ticked, $available]) {
            foreach (WorkoutTemplateRules::FREQUENCIES as $frequency) {
                $plan = $this->build([
                    'training_location' => $location, 'equipment' => $ticked,
                    'training_days' => array_slice(self::ALL_DAYS, 0, $frequency),
                ]);
                $label = "{$location} [".implode(',', $ticked)."] {$frequency}×";
                foreach ($plan['days'] as $day) {
                    $this->assertNotEmpty($day['exercises'], "{$label} {$day['name']}: empty day");
                }
                foreach ($this->exercises($plan) as $e) {
                    $this->assertSame([], array_diff($e->equipment, $available), "{$label}: {$e->slug}");
                }
            }
        }

        // The full gym uses what it has: barbells and machines show up.
        $equipment = collect($this->exercises($this->build()))->flatMap->equipment->unique();
        $this->assertTrue($equipment->contains('barbell'));
    }

    public function test_home_without_equipment_still_trains_the_back_on_pull_days(): void
    {
        $this->seedCatalog();
        foreach ([5, 6] as $frequency) {
            foreach (['beginner', 'advanced'] as $experience) {
                $plan = $this->build([
                    'training_location' => 'home', 'equipment' => [], 'experience' => $experience, 'session_minutes' => 30,
                    'training_days' => array_slice(self::ALL_DAYS, 0, $frequency),
                ]);
                foreach ($plan['days'] as $day) {
                    if (! str_starts_with($day['name'], 'Puxar')) {
                        continue;
                    }
                    $patterns = array_map(fn ($e) => $e['exercise']->movement_pattern, $day['exercises']);
                    $this->assertContains('horizontal_pull', $patterns, "{$frequency}× {$experience} {$day['name']}");
                    $this->assertNotSame(['core'], array_values(array_unique($patterns)));
                }
            }
        }
    }

    public function test_injuries_exclude_contraindicated_exercises(): void
    {
        $this->seedCatalog();

        foreach (ExerciseOptions::INJURIES as $injury) {
            foreach ([2, 4, 6] as $frequency) {
                $plan = $this->build(['injuries' => [$injury], 'training_days' => array_slice(self::ALL_DAYS, 0, $frequency)]);
                foreach ($this->exercises($plan) as $e) {
                    $this->assertNotContains($injury, $e->contraindications, "{$injury} {$frequency}×: {$e->slug}");
                }
            }
        }

        $plan = $this->build(['injuries' => ['shoulder', 'knee', 'lower_back'], 'training_location' => 'home', 'equipment' => ['dumbbell']]);
        foreach ($this->exercises($plan) as $e) {
            $this->assertSame([], array_intersect($e->contraindications, ['shoulder', 'knee', 'lower_back']), $e->slug);
        }
        $this->assertNotEmpty($this->exercises($plan));
    }

    public function test_level_never_goes_above_the_experience(): void
    {
        $this->seedCatalog();

        foreach (['beginner' => ['beginner'], 'intermediate' => ['beginner', 'intermediate']] as $experience => $levels) {
            foreach ($this->exercises($this->build(['experience' => $experience, 'training_days' => self::ALL_DAYS])) as $e) {
                $this->assertContains($e->level, $levels, "{$experience}: {$e->slug}");
            }
        }
    }

    public function test_inactive_exercises_are_left_out(): void
    {
        $this->exercise('supino', 'horizontal_push');
        $this->exercise('flexao', 'horizontal_push', 'chest', ['is_active' => false]);
        $this->template(array_fill(0, 4, ['horizontal_push', 'chest']));

        $plan = $this->build(['training_days' => ['mon', 'thu']]);
        $this->assertSame(['supino'], array_values(array_unique(array_map(fn ($e) => $e->slug, $this->exercises($plan)))));
    }

    public function test_a_slot_without_its_muscle_takes_another_of_the_pattern_and_an_impossible_one_is_skipped(): void
    {
        $this->exercise('supino', 'horizontal_push', 'chest');
        $this->exercise('mergulho', 'horizontal_push', 'triceps');
        $this->exercise('agachamento', 'squat', 'quadriceps');
        $this->exercise('rosca', 'isolation', 'biceps');
        $this->template([
            ['squat'], ['vertical_pull', 'back'], ['horizontal_push', 'chest'], ['horizontal_push', 'chest'],
            ['isolation', 'calves'], ['hinge'], ['core', 'abs'],
        ]);

        $plan = $this->build(['training_days' => ['mon', 'thu'], 'session_minutes' => 30]);

        // Pulling has no exercise: skipped. Second chest slot: chest is used, so the other push.
        // Calves: isolation keeps its muscle, so it is skipped (no biceps curl on its place).
        $this->assertSame(['agachamento', 'supino', 'mergulho'], array_map(fn ($i) => $i['exercise']->slug, $plan['days'][0]['exercises']));

        // Free slots further down fill the places of the skipped ones.
        $this->exercise('panturrilha', 'isolation', 'calves');
        $this->exercise('prancha', 'core', 'abs');
        $plan = $this->build(['training_days' => ['mon', 'thu'], 'session_minutes' => 30]);
        $this->assertSame(['agachamento', 'supino', 'mergulho', 'panturrilha'], array_map(fn ($i) => $i['exercise']->slug, $plan['days'][0]['exercises']));
    }

    public function test_leg_days_get_no_upper_body_isolation(): void
    {
        $this->seedCatalog();
        $upper = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms'];

        foreach (['gym' => [], 'building_gym' => [], 'home' => ['dumbbell', 'bench']] as $location => $equipment) {
            $plan = $this->build(['training_location' => $location, 'equipment' => $equipment, 'training_days' => ['mon', 'tue', 'thu', 'fri']]);
            foreach ([1, 3] as $legDay) {
                foreach ($plan['days'][$legDay]['exercises'] as $item) {
                    $e = $item['exercise'];
                    if (! ExerciseOptions::isCompound($e->movement_pattern)) {
                        $this->assertNotContains($e->primary_muscle, $upper, "{$location} {$plan['days'][$legDay]['name']}: {$e->slug}");
                    }
                }
            }
        }
    }

    public function test_days_with_the_same_slot_vary_the_exercise(): void
    {
        $this->exercise('supino-reto', 'horizontal_push');
        $this->exercise('supino-inclinado', 'horizontal_push');
        $this->exercise('agachamento', 'squat', 'quadriceps');
        $this->template([['horizontal_push', 'chest'], ['squat'], ['squat'], ['squat']]);

        $plan = $this->build(['training_days' => ['mon', 'thu'], 'session_minutes' => 30]);

        $this->assertSame('supino-reto', $plan['days'][0]['exercises'][0]['exercise']->slug);
        $this->assertSame('supino-inclinado', $plan['days'][1]['exercises'][0]['exercise']->slug);
        // The squat appears once per day even with three squat slots.
        $this->assertCount(2, $plan['days'][1]['exercises']);
    }

    public function test_sets_reps_and_rest_follow_level_goal_and_pattern(): void
    {
        $this->exercise('supino', 'horizontal_push');
        $this->exercise('crucifixo', 'isolation', 'chest');
        $this->exercise('prancha', 'core', 'abs');
        foreach (QuestionnaireOptions::GOALS as $goal) {
            $this->template([['horizontal_push', 'chest'], ['isolation', 'chest'], ['core', 'abs'], ['squat']], null, $goal);
        }

        $prescriptions = fn (array $plan) => array_map(
            fn ($i) => [$i['exercise']->slug, $i['sets'], $i['reps_min'], $i['reps_max'], $i['rest_seconds']],
            $plan['days'][0]['exercises'],
        );

        // Beginner 2–3 sets (compounds at the top), gain muscle 8–12 reps, compounds rest 120 s.
        $this->assertSame([
            ['supino', 3, 8, 12, 120], ['crucifixo', 2, 8, 12, 60], ['prancha', 2, 8, 12, 60],
        ], $prescriptions($this->build(['experience' => 'beginner', 'training_days' => ['mon', 'thu']])));

        // Intermediate 3–4, lose fat 10–15, compounds rest 90 s.
        $this->assertSame([
            ['supino', 4, 10, 15, 90], ['crucifixo', 3, 10, 15, 60], ['prancha', 3, 10, 15, 60],
        ], $prescriptions($this->build(['experience' => 'intermediate', 'goal' => 'lose_fat', 'training_days' => ['mon', 'thu']])));

        Settings::update(['reps.maintain.min' => 6, 'rest.isolation' => 45, 'sets.advanced.max' => 5], User::factory()->create());
        $this->assertSame([
            ['supino', 5, 6, 12, 90], ['crucifixo', 3, 6, 12, 45], ['prancha', 3, 6, 12, 45],
        ], $prescriptions($this->build(['goal' => 'maintain', 'goal_pace' => null, 'training_days' => ['mon', 'thu']])));
    }

    public function test_uses_the_latest_template_version(): void
    {
        $this->exercise('supino', 'horizontal_push');
        $this->exercise('agachamento', 'squat', 'quadriceps');
        $this->template(array_fill(0, 4, ['horizontal_push', 'chest']));
        $this->template(array_fill(0, 4, ['squat']));

        $plan = $this->build(['training_days' => ['mon', 'thu']]);

        $this->assertSame(2, $plan['template']->version);
        $this->assertSame('agachamento', $plan['days'][0]['exercises'][0]['exercise']->slug);
    }

    public function test_cardio_by_goal_preferably_on_days_without_weights(): void
    {
        $this->exercise('agachamento', 'squat', 'quadriceps');
        foreach (QuestionnaireOptions::GOALS as $goal) {
            $this->template(array_fill(0, 4, ['squat']), null, $goal);
        }
        $days = ['mon', 'thu'];

        $this->assertNull($this->build(['training_days' => $days])['cardio']);

        $this->assertSame(
            ['type' => 'running', 'sessions' => 3, 'minutes' => 30, 'intensity' => 'moderate', 'days' => ['tue', 'wed', 'fri']],
            $this->build(['training_days' => $days, 'goal' => 'lose_fat', 'wants_cardio' => true, 'cardio_preference' => 'running'])['cardio'],
        );
        $this->assertSame(
            ['type' => 'walking', 'sessions' => 2, 'minutes' => 30, 'intensity' => 'moderate', 'days' => ['tue', 'wed']],
            $this->build(['training_days' => $days, 'goal' => 'maintain', 'wants_cardio' => true, 'cardio_preference' => 'any'])['cardio'],
        );
        $this->assertSame(
            ['type' => 'cycling', 'sessions' => 2, 'minutes' => 20, 'intensity' => 'light', 'days' => ['tue', 'wed']],
            $this->build(['training_days' => $days, 'wants_cardio' => true, 'cardio_preference' => 'cycling'])['cardio'],
        );

        // Not enough rest days: the rest go on training days.
        Settings::update(['cardio.lose_fat.sessions' => 4, 'cardio.lose_fat.minutes' => 40], User::factory()->create());
        WorkoutTemplate::saveVersion(6, 'lose_fat', array_fill(0, 6, ['name' => 'X', 'slots' => array_fill(0, 4, ['pattern' => 'squat', 'muscle' => null])]), null);
        $cardio = $this->build(['training_days' => self::ALL_DAYS, 'goal' => 'lose_fat', 'wants_cardio' => true, 'cardio_preference' => 'elliptical'])['cardio'];
        $this->assertSame(['mon', 'tue', 'wed', 'sun'], $cardio['days']);
        $this->assertSame(40, $cardio['minutes']);
    }
}
