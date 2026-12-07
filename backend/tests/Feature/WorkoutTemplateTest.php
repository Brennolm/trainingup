<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Exercise;
use App\Models\User;
use App\Models\WorkoutTemplate;
use App\Services\ExerciseImporter;
use App\Support\QuestionnaireOptions;
use App\Support\WorkoutTemplateRules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WorkoutTemplateTest extends TestCase
{
    use RefreshDatabase;

    /** @return list<array{frequency: int, goal: string, days: array}> */
    private function seedFile(): array
    {
        return json_decode((string) file_get_contents(database_path('data/workout-templates.json')), true);
    }

    private function seedTemplates(): void
    {
        foreach ($this->seedFile() as $t) {
            WorkoutTemplate::saveVersion($t['frequency'], $t['goal'], WorkoutTemplateRules::validate($t['frequency'], $t['days']), null);
        }
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => Role::Admin, 'name' => 'Brenno Admin']);
    }

    /** A valid 2× template with the given slots on both days. */
    private function days(array $slots, string $prefix = 'Dia'): array
    {
        return [['name' => "{$prefix} A", 'slots' => $slots], ['name' => "{$prefix} B", 'slots' => $slots]];
    }

    private function slots(int $count): array
    {
        return array_fill(0, $count, ['pattern' => 'squat', 'muscle' => null]);
    }

    public function test_initial_templates_cover_every_frequency_and_goal_and_are_valid(): void
    {
        $file = $this->seedFile();
        $combos = array_map(fn ($t) => "{$t['frequency']}-{$t['goal']}", $file);
        $expected = [];
        foreach (WorkoutTemplateRules::FREQUENCIES as $f) {
            foreach (QuestionnaireOptions::GOALS as $g) {
                $expected[] = "{$f}-{$g}";
            }
        }
        $this->assertEqualsCanonicalizing($expected, $combos);

        foreach ($file as $t) {
            // Throws when invalid; full days so the longest sessions (75+ min) get 7 exercises.
            $days = WorkoutTemplateRules::validate($t['frequency'], $t['days']);
            foreach ($days as $day) {
                $this->assertCount(WorkoutTemplateRules::MAX_SLOTS, $day['slots'], "{$t['frequency']}-{$t['goal']} {$day['name']}");
            }
        }
    }

    public function test_every_slot_of_the_initial_templates_has_exercises_in_the_catalog(): void
    {
        app(ExerciseImporter::class)->import(database_path('data/exercises.csv'));
        $exercises = Exercise::where('is_active', true)->get();

        foreach ($this->seedFile() as $t) {
            foreach ($t['days'] as $day) {
                foreach ($day['slots'] as $slot) {
                    $matches = $exercises->filter(fn (Exercise $e) => $e->movement_pattern === $slot['pattern']
                        && ($slot['muscle'] === null || $e->primary_muscle === $slot['muscle']));
                    $this->assertNotEmpty($matches, "{$t['frequency']}-{$t['goal']} {$day['name']}: {$slot['pattern']}/{$slot['muscle']}");
                }
            }
        }
    }

    public function test_admin_lists_the_current_version_of_each_template(): void
    {
        $this->seedTemplates();
        WorkoutTemplate::saveVersion(3, 'maintain', $this->validThreeDays(), null);

        $response = $this->actingAs($this->admin())->fromSpa()->getJson('/api/admin/workout-templates')
            ->assertOk()
            ->assertJsonCount(15, 'data');
        $three = collect($response->json('data'))->firstWhere(fn ($t) => $t['frequency'] === 3 && $t['goal'] === 'maintain');
        $this->assertSame(2, $three['version']);
        $this->assertSame('Treino 1', $three['days'][0]['name']);

        $this->actingAs(User::factory()->create())->getJson('/api/admin/workout-templates')->assertForbidden();
    }

    private function validThreeDays(): array
    {
        return array_map(fn ($n) => ['name' => "Treino {$n}", 'slots' => $this->slots(4)], [1, 2, 3]);
    }

    public function test_saving_creates_a_new_version_and_keeps_the_old_one(): void
    {
        $this->seedTemplates();
        $admin = $this->admin();
        $v1 = WorkoutTemplate::currentFor(2, 'gain_muscle');
        $days = $v1->days;
        $days[0]['slots'][6] = ['pattern' => 'isolation', 'muscle' => 'calves'];
        $days[1]['name'] = '  B — Corpo todo  ';

        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/workout-templates/2/gain_muscle', ['days' => $days])
            ->assertOk()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('data.author', 'Brenno Admin')
            ->assertJsonPath('data.days.1.name', 'B — Corpo todo')
            ->assertJsonPath('data.days.0.slots.6', ['pattern' => 'isolation', 'muscle' => 'calves'])
            ->assertJsonPath('message', 'Versão 2 salva. Vale para os planos gerados daqui em diante.');

        // Version 1 is untouched (plans built from it keep it).
        $this->assertSame($v1->days, $v1->fresh()->days);
        $this->assertSame(2, WorkoutTemplate::currentFor(2, 'gain_muscle')->version);

        // Saving the same content again does not create a version.
        $this->putJson('/api/admin/workout-templates/2/gain_muscle', ['days' => WorkoutTemplate::currentFor(2, 'gain_muscle')->days])
            ->assertOk()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('message', 'Nada mudou: o molde continua na versão 2.');

        $this->getJson('/api/admin/workout-templates/2/gain_muscle/versions')
            ->assertOk()
            ->assertJsonPath('data.*.version', [2, 1])
            ->assertJsonPath('data.1.author', null);
    }

    public function test_template_validation(): void
    {
        $this->seedTemplates();
        $this->actingAs($this->admin())->fromSpa();
        $put = fn (array $days) => $this->putJson('/api/admin/workout-templates/2/maintain', ['days' => $days]);

        $put([['name' => 'Só um', 'slots' => $this->slots(4)]])
            ->assertJsonPath('errors.days', ['O molde de 2 treinos por semana precisa ter 2 dias.']);
        $put($this->days($this->slots(3)))->assertJsonValidationErrors(['days.0.slots', 'days.1.slots']);
        $put($this->days($this->slots(8)))->assertJsonValidationErrors('days.0.slots');
        $put($this->days([...$this->slots(3), ['pattern' => 'jump', 'muscle' => 'knees']]))
            ->assertJsonValidationErrors(['days.0.slots.3.pattern', 'days.0.slots.3.muscle']);
        $put($this->days([...$this->slots(3), ['pattern' => 'isolation', 'muscle' => null]]))
            ->assertJsonPath('errors', [
                'days.0.slots.3.muscle' => ['Escolha o grupo muscular da vaga de isolado.'],
                'days.1.slots.3.muscle' => ['Escolha o grupo muscular da vaga de isolado.'],
            ]);
        $put([['name' => '', 'slots' => $this->slots(4)], ['name' => str_repeat('x', 41), 'slots' => $this->slots(4)]])
            ->assertJsonValidationErrors(['days.0.name', 'days.1.name']);

        $this->assertSame(1, WorkoutTemplate::currentFor(2, 'maintain')->version);
    }

    public function test_unknown_templates_are_not_found(): void
    {
        $this->seedTemplates();
        $this->actingAs($this->admin())->fromSpa();

        $this->putJson('/api/admin/workout-templates/7/maintain', ['days' => []])->assertNotFound();
        $this->putJson('/api/admin/workout-templates/2/bulk', ['days' => []])->assertNotFound();
        $this->getJson('/api/admin/workout-templates/1/maintain/versions')->assertNotFound();
    }
}
