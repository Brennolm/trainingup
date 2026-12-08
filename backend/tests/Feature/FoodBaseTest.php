<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Food;
use App\Models\FoodGroup;
use App\Models\MealTemplate;
use App\Models\User;
use App\Services\DietPlanGenerator;
use App\Services\FoodImporter;
use App\Support\MealTemplateRules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use RuntimeException;
use Tests\Concerns\DietFixtures;
use Tests\TestCase;

/** Phase 10.1–10.2: the food base (TACO import, groups, admin, own foods) and the meal templates. */
class FoodBaseTest extends TestCase
{
    use DietFixtures, RefreshDatabase;

    private function admin(): User
    {
        $admin = User::factory()->create();
        $admin->forceFill(['role' => Role::Admin])->save();

        return $admin;
    }

    private function import(?string $foods = null): array
    {
        return app(FoodImporter::class)->import(
            database_path('data/food-groups.csv'),
            database_path('data/taco.csv'),
            $foods ?? database_path('data/foods.csv'),
        );
    }

    public function test_imports_taco_and_the_reviewed_selection_once(): void
    {
        $this->assertSame(['groups' => 8, 'foods' => 594], $this->import());

        // TACO foods with data (5 of the 597 have no values); the 2 milks come from the admin.
        $this->assertSame(592, Food::where('source', Food::TACO)->count());
        $this->assertSame(2, Food::where('source', Food::ADMIN)->count());
        $rice = Food::where('slug', 'arroz-branco')->sole();
        $this->assertSame(3, $rice->taco_number);
        $this->assertSame('Arroz branco cozido', $rice->name);
        $this->assertSame('grains', $rice->group->slug);
        $this->assertSame(128.0, $rice->kcal);
        $this->assertSame(0.36, $rice->raw_factor);
        $this->assertSame('Cereais e derivados', $rice->category);
        $egg = Food::where('slug', 'ovo-cozido')->sole();
        $this->assertTrue($egg->by_unit);
        $this->assertSame(['egg'], $egg->contains);
        // Not reviewed: kept as in TACO, without a group. A name fix from the review applies.
        $this->assertNull(Food::where('taco_number', 56)->sole()->food_group_id);
        $this->assertSame('Feijoada', Food::where('taco_number', 540)->sole()->name);
        $this->assertFalse(Food::where('taco_number', 458)->exists()); // milk without data in TACO
        $this->assertSame('Leite de vaca integral', Food::where('slug', 'leite-integral')->sole()->name);

        // Running again adds nothing and keeps admin edits.
        $rice->update(['name' => 'Arroz (editado)']);
        $this->assertSame(['groups' => 0, 'foods' => 0], $this->import());
        $this->assertSame('Arroz (editado)', $rice->refresh()->name);
        $this->artisan('foods:import')->assertSuccessful()->expectsOutputToContain('foods created: 0');
    }

    public function test_an_invalid_reviewed_row_aborts_the_import(): void
    {
        $path = storage_path('framework/testing/foods-invalid.csv');
        File::ensureDirectoryExists(dirname($path));
        File::put($path, implode(';', FoodImporter::FOOD_COLUMNS)."\n".'arroz;3;Arroz;nao-existe;100;;;;;;;;;;;;'."\n");

        try {
            $this->import($path);
            $this->fail('The import should fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('line 2', $e->getMessage());
        } finally {
            File::delete($path);
        }
        $this->assertSame(0, Food::count());
    }

    public function test_the_real_meal_templates_are_valid(): void
    {
        $this->import();
        $templates = json_decode(file_get_contents(database_path('data/meal-templates.json')), true);

        $this->assertSame([3, 4, 5, 6], array_column($templates, 'meals_per_day'));
        foreach ($templates as $t) {
            $meals = MealTemplateRules::validate($t['meals_per_day'], $t['meals']);
            $this->assertCount($t['meals_per_day'], $meals);
        }
    }

    public function test_people_see_the_base_and_only_their_own_foods(): void
    {
        $this->seedDietBase();
        [$ana, $bia] = User::factory()->count(2)->create();
        $mine = $ana->ownFoods()->create(['source' => Food::USER, 'name' => 'Granola da Ana', 'kcal' => 400, 'protein_g' => 10, 'fat_g' => 10, 'carbs_g' => 60, 'contains' => []]);
        $bia->ownFoods()->create(['source' => Food::USER, 'name' => 'Granola da Bia', 'kcal' => 400, 'protein_g' => 10, 'fat_g' => 10, 'carbs_g' => 60, 'contains' => []]);
        $this->foods['batata']->update(['is_active' => false]);

        $names = array_column($this->actingAs($ana)->fromSpa()->getJson('/api/foods')->assertOk()->json('data'), 'name');
        $this->assertContains('Granola da Ana', $names);
        $this->assertNotContains('Granola da Bia', $names);
        $this->assertNotContains('Batata', $names);
        $this->assertContains('Arroz', $names);

        $groups = $this->actingAs($ana)->fromSpa()->getJson('/api/food-groups')->assertOk()->json('data');
        $this->assertSame('breads', $groups[0]['slug']);
        $this->assertSame(['Pao', 'Tapioca'], array_column($groups[0]['foods'], 'name'));
        $this->assertNotContains($mine->id, collect($groups)->flatMap(fn ($g) => array_column($g['foods'], 'id'))->all());
    }

    public function test_own_food_from_the_label(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->fromSpa()->postJson('/api/my-foods', [
            'name' => 'Whey protein', 'portion_g' => 30, 'kcal' => 120, 'protein_g' => 24, 'carbs_g' => 3, 'fat_g' => 1.5, 'sodium_mg' => 60,
        ])->assertCreated()
            ->assertJsonPath('data.is_own', true)
            ->assertJsonPath('data.kcal', 400)
            ->assertJsonPath('data.protein_g', 80)
            ->assertJsonPath('data.fat_g', 5)
            ->assertJsonPath('data.sodium_mg', 200)
            ->assertJsonPath('data.fiber_g', null)
            ->assertJsonPath('data.label_portion_g', 30)
            ->assertJsonPath('data.measure', 'porção')
            ->assertJsonPath('data.measure_g', 30);
        $id = $response->json('data.id');

        // Same name twice, macros heavier than the portion, impossible calories.
        $this->actingAs($user)->fromSpa()->postJson('/api/my-foods', ['name' => 'Whey protein', 'portion_g' => 30, 'kcal' => 1, 'protein_g' => 1, 'carbs_g' => 1, 'fat_g' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->actingAs($user)->fromSpa()->postJson('/api/my-foods', ['name' => 'X', 'portion_g' => 30, 'kcal' => 100, 'protein_g' => 20, 'carbs_g' => 20, 'fat_g' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('carbs_g');
        $this->actingAs($user)->fromSpa()->postJson('/api/my-foods', ['name' => 'X', 'portion_g' => 10, 'kcal' => 100, 'protein_g' => 1, 'carbs_g' => 1, 'fat_g' => 1])
            ->assertUnprocessable()->assertJsonValidationErrors('kcal');

        $this->actingAs($user)->fromSpa()->putJson("/api/my-foods/{$id}", [
            'name' => 'Whey', 'portion_g' => 25, 'kcal' => 100, 'protein_g' => 20, 'carbs_g' => 2, 'fat_g' => 1,
        ])->assertOk()->assertJsonPath('data.name', 'Whey')->assertJsonPath('data.kcal', 400);

        $this->actingAs($user)->fromSpa()->getJson('/api/my-foods')->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs(User::factory()->create())->fromSpa()->putJson("/api/my-foods/{$id}", ['name' => 'Meu'])->assertNotFound();
        $this->actingAs(User::factory()->create())->fromSpa()->deleteJson("/api/my-foods/{$id}")->assertNotFound();
    }

    public function test_own_food_used_by_a_plan_is_hidden_instead_of_deleted(): void
    {
        $user = User::factory()->create();
        $make = fn (string $name) => $user->ownFoods()->create(['source' => Food::USER, 'name' => $name, 'kcal' => 100, 'protein_g' => 1, 'fat_g' => 1, 'carbs_g' => 1, 'contains' => []]);
        $unused = $make('Sem uso');
        $used = $make('Em uso');
        $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
            ['day_type' => 'all', 'meals' => [['name' => 'Café', 'items' => [['food_id' => $used->id, 'grams' => 50]]]]],
        ]])->assertOk();

        $this->actingAs($user)->fromSpa()->deleteJson("/api/my-foods/{$unused->id}")->assertNoContent();
        $this->assertModelMissing($unused);
        $this->actingAs($user)->fromSpa()->deleteJson("/api/my-foods/{$used->id}")->assertNoContent();
        $this->assertFalse($used->refresh()->is_active);
        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/current')->assertJsonPath('data.days.0.meals.0.items.0.food.name', 'Em uso');
        $this->actingAs($user)->fromSpa()->getJson('/api/my-foods')->assertJsonCount(0, 'data');
        // The name is free again.
        $this->actingAs($user)->fromSpa()->postJson('/api/my-foods', ['name' => 'Em uso', 'portion_g' => 10, 'kcal' => 10, 'protein_g' => 1, 'carbs_g' => 1, 'fat_g' => 0])->assertCreated();
    }

    public function test_admin_manages_foods_and_groups(): void
    {
        $this->seedDietBase();
        $admin = $this->admin();
        $input = [
            'name' => 'Pasta de amendoim', 'category' => 'Oleaginosas', 'food_group_id' => $this->groups['fats']->id, 'sort_order' => 5,
            'kcal' => 600, 'protein_g' => 25, 'fat_g' => 50, 'carbs_g' => 15, 'fiber_g' => 6, 'sodium_mg' => null,
            'portion_g' => 15, 'measure' => 'colher de sopa', 'measure_plural' => 'colheres de sopa', 'measure_g' => 15,
            'by_unit' => false, 'raw_factor' => null, 'contains' => ['gluten'], 'is_active' => true,
        ];

        $this->actingAs(User::factory()->create())->fromSpa()->getJson('/api/admin/foods')->assertForbidden();

        $id = $this->actingAs($admin)->fromSpa()->postJson('/api/admin/foods', $input)
            ->assertCreated()->assertJsonPath('data.source', 'admin')->assertJsonPath('data.slug', 'pasta-de-amendoim')->json('data.id');

        $this->actingAs($admin)->fromSpa()->putJson("/api/admin/foods/{$id}", [...$input, 'name' => 'Pasta de amendoim integral', 'is_active' => false])
            ->assertOk()->assertJsonPath('data.slug', 'pasta-de-amendoim')->assertJsonPath('data.is_active', false);

        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/foods', [...$input, 'name' => 'Arroz'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/foods', [...$input, 'name' => 'Outro', 'carbs_g' => 60])
            ->assertUnprocessable()->assertJsonValidationErrors('carbs_g');
        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/foods', [...$input, 'name' => 'Outro', 'portion_g' => null])
            ->assertUnprocessable()->assertJsonValidationErrors('portion_g');
        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/foods', [...$input, 'name' => 'Outro', 'by_unit' => true, 'measure' => null])
            ->assertUnprocessable()->assertJsonValidationErrors('measure_g');

        // People's own foods are not part of the admin base.
        $own = User::factory()->create()->ownFoods()->create(['source' => Food::USER, 'name' => 'Meu', 'kcal' => 1, 'protein_g' => 0, 'fat_g' => 0, 'carbs_g' => 0, 'contains' => []]);
        $this->assertNotContains('Meu', array_column($this->actingAs($admin)->fromSpa()->getJson('/api/admin/foods')->json('data'), 'name'));
        $this->actingAs($admin)->fromSpa()->putJson("/api/admin/foods/{$own->id}", $input)->assertNotFound();

        // Groups: create, rename, deactivate, reorder.
        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/food-groups', ['name' => 'Bebidas', 'role' => 'fixed'])
            ->assertCreated()->assertJsonPath('data.6.slug', 'bebidas');
        $group = FoodGroup::where('slug', 'bebidas')->sole();
        $this->actingAs($admin)->fromSpa()->putJson("/api/admin/food-groups/{$group->id}", ['name' => 'Bebidas e sucos', 'role' => 'carb', 'is_active' => false])
            ->assertOk()->assertJsonPath('data.6.name', 'Bebidas e sucos')->assertJsonPath('data.6.is_active', false);
        $ids = FoodGroup::orderByDesc('sort_order')->pluck('id')->all();
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/food-groups/order', ['ids' => $ids])
            ->assertOk()->assertJsonPath('data.0.slug', 'bebidas');
        $this->actingAs($admin)->fromSpa()->postJson('/api/admin/food-groups', ['name' => 'Frutas', 'role' => 'fixed'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
    }

    public function test_admin_meal_templates_are_versioned(): void
    {
        $this->seedDietBase();
        $admin = $this->admin();
        $plan = app(DietPlanGenerator::class)->generate($this->dietQuestionnaire());
        $meals = MealTemplate::currentFor(3)->meals;

        $this->actingAs($admin)->fromSpa()->getJson('/api/admin/meal-templates')->assertOk()
            ->assertJsonPath('data.0.meals_per_day', 3)->assertJsonPath('data.0.version', 1);

        $meals[0]['name'] = 'Desjejum';
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => $meals])
            ->assertOk()->assertJsonPath('data.version', 2)->assertJsonPath('message', 'Versão 2 salva. Vale para os planos gerados daqui em diante.');
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => $meals])
            ->assertOk()->assertJsonPath('data.version', 2);
        $this->actingAs($admin)->fromSpa()->getJson('/api/admin/meal-templates/3/versions')->assertOk()->assertJsonCount(2, 'data');
        // The existing plan keeps the version it was built from (SPEC 5.3 item 9).
        $this->assertSame(1, $plan->refresh()->template->version);
        $this->assertSame('Café da manhã', $plan->days[0]->meals[0]->name);

        $bad = $meals;
        $bad[0]['kcal_pct'] = 50;
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => $bad])
            ->assertUnprocessable()->assertJsonValidationErrors('meals');
        $bad = $meals;
        $bad[1]['slots'][0]['food'] = 'banana'; // a fruit in a grains slot
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => $bad])
            ->assertUnprocessable()->assertJsonValidationErrors('meals.1.slots.0.food');
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => array_slice($meals, 0, 2)])
            ->assertUnprocessable()->assertJsonValidationErrors('meals');
        $this->actingAs($admin)->fromSpa()->putJson('/api/admin/meal-templates/4', ['meals' => $meals])->assertNotFound();
        $this->actingAs(User::factory()->create())->fromSpa()->putJson('/api/admin/meal-templates/3', ['meals' => $meals])->assertForbidden();
    }

    public function test_questionnaire_keeps_the_foods_the_person_does_not_eat(): void
    {
        $this->seedDietBase();
        $q = $this->dietQuestionnaire();
        $q->user->consents()->create(['type' => 'health_data', 'version' => config('trainingup.legal_versions.health_data'), 'accepted_at' => now(), 'ip_address' => '127.0.0.1']);
        $body = ['diet_restrictions' => [], 'meals_per_day' => 4, 'diet_split' => 'single'];

        $this->actingAs($q->user)->fromSpa()->putJson('/api/questionnaire/sections/diet', [
            ...$body, 'excluded_foods' => [$this->foods['tofu']->id, $this->foods['arroz']->id],
        ])->assertOk()->assertJsonPath('data.diet.excluded_foods', [$this->foods['arroz']->id, $this->foods['tofu']->id]);

        // Left out (older app): the saved answer stays.
        $this->actingAs($q->user)->fromSpa()->putJson('/api/questionnaire/sections/diet', $body)
            ->assertOk()->assertJsonPath('data.diet.excluded_foods', [$this->foods['arroz']->id, $this->foods['tofu']->id]);

        // Only foods of the base's groups.
        $loose = Food::create(['source' => Food::TACO, 'taco_number' => 999, 'name' => 'Pastel', 'kcal' => 300, 'protein_g' => 8, 'fat_g' => 20, 'carbs_g' => 25, 'contains' => []]);
        $this->actingAs($q->user)->fromSpa()->putJson('/api/questionnaire/sections/diet', [...$body, 'excluded_foods' => [$loose->id]])
            ->assertUnprocessable()->assertJsonValidationErrors('excluded_foods.0');
    }
}
