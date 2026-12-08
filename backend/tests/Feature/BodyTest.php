<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\MeasurementType;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Phase 9 (SPEC 5.8): body weight, measurements and the admin list of measurements. */
class BodyTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->user = User::factory()->create(['password' => 'senha1234']);
        $this->actingAs($this->user)->fromSpa();
    }

    private function type(string $slug): MeasurementType
    {
        return MeasurementType::where('slug', $slug)->firstOrFail();
    }

    public function test_starts_with_the_six_measurements_of_the_spec(): void
    {
        $this->getJson('/api/body-measurements')->assertOk()
            ->assertJsonPath('data.types.*.name', ['Cintura', 'Pescoço', 'Braço', 'Peito', 'Quadril', 'Coxa'])
            ->assertJsonPath('data.entries', []);
    }

    public function test_one_weight_per_day_saving_again_replaces_it(): void
    {
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 80.456])->assertOk()
            ->assertJsonPath('data', ['date' => '2026-12-05', 'weight_kg' => 80.46]);
        $this->putJson('/api/body-weights/2026-12-01', ['weight_kg' => 81])->assertOk();
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 79.8])->assertOk();

        $this->getJson('/api/body-weights')->assertOk()->assertExactJson(['data' => [
            ['date' => '2026-12-01', 'weight_kg' => 81],
            ['date' => '2026-12-05', 'weight_kg' => 79.8],
        ]]);
        $this->assertDatabaseCount('body_weights', 2);
    }

    public function test_weight_is_validated(): void
    {
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 29])->assertJsonValidationErrors('weight_kg');
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 301])->assertJsonValidationErrors('weight_kg');
        $this->putJson('/api/body-weights/2026-12-05', [])->assertJsonValidationErrors('weight_kg');
        $this->putJson('/api/body-weights/2026-02-30', ['weight_kg' => 80])->assertJsonValidationErrors('date');
        $this->putJson('/api/body-weights/hoje', ['weight_kg' => 80])->assertJsonValidationErrors('date');
        $this->putJson('/api/body-weights/'.now()->addDays(3)->toDateString(), ['weight_kg' => 80])->assertJsonValidationErrors('date');
        $this->assertDatabaseCount('body_weights', 0);
    }

    public function test_deleting_a_weight_is_idempotent(): void
    {
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 80])->assertOk();

        $this->deleteJson('/api/body-weights/2026-12-05')->assertNoContent();
        $this->deleteJson('/api/body-weights/2026-12-05')->assertNoContent();
        $this->assertDatabaseCount('body_weights', 0);
    }

    public function test_weights_are_private(): void
    {
        $other = User::factory()->create();
        $other->bodyWeights()->create(['measured_on' => '2026-12-05', 'weight_kg' => 60]);

        $this->getJson('/api/body-weights')->assertExactJson(['data' => []]);
        $this->deleteJson('/api/body-weights/2026-12-05')->assertNoContent();
        $this->assertDatabaseCount('body_weights', 1);
    }

    public function test_saves_measurements_of_a_day_and_null_removes_one(): void
    {
        $waist = $this->type('cintura')->id;
        $arm = $this->type('braco')->id;

        $this->putJson('/api/body-measurements/2026-12-01', ['values' => [$waist => 84.04, $arm => 35]])->assertOk()
            ->assertJsonPath('data.date', '2026-12-01')
            ->assertJsonPath("data.values.{$waist}", 84)
            ->assertJsonPath("data.values.{$arm}", 35);
        $this->putJson('/api/body-measurements/2026-12-08', ['values' => [$waist => 82.5]])->assertOk();
        // Types left out are kept; null removes.
        $this->putJson('/api/body-measurements/2026-12-01', ['values' => [$waist => null]])->assertOk()
            ->assertJsonPath('data.values', [(string) $arm => 35]);

        $this->getJson('/api/body-measurements')
            ->assertJsonPath('data.entries.0.date', '2026-12-01')
            ->assertJsonPath('data.entries.0.values', [(string) $arm => 35])
            ->assertJsonPath('data.entries.1.values', [(string) $waist => 82.5]);
        $this->assertDatabaseCount('body_measurements', 2);
    }

    public function test_measurements_are_validated(): void
    {
        $waist = $this->type('cintura')->id;

        $this->putJson('/api/body-measurements/2026-12-01', ['values' => []])->assertJsonValidationErrors('values');
        $this->putJson('/api/body-measurements/2026-12-01', ['values' => [$waist => 5]])->assertJsonValidationErrors("values.{$waist}");
        $this->putJson('/api/body-measurements/2026-12-01', ['values' => [9999 => 80]])
            ->assertJsonValidationErrors(['values' => 'Escolha medidas da lista.']);
        $this->putJson('/api/body-measurements/2026-13-01', ['values' => [$waist => 80]])->assertJsonValidationErrors('date');
        $this->assertDatabaseCount('body_measurements', 0);
    }

    public function test_inactive_measurements_stay_for_whoever_has_history(): void
    {
        $neck = $this->type('pescoco');
        $this->putJson('/api/body-measurements/2026-12-01', ['values' => [$neck->id => 38]])->assertOk();
        $neck->update(['is_active' => false]);

        $this->getJson('/api/body-measurements')
            ->assertJsonPath('data.types.1', ['id' => $neck->id, 'name' => 'Pescoço', 'is_active' => false])
            ->assertJsonCount(6, 'data.types');

        $this->actingAs(User::factory()->create())->getJson('/api/body-measurements')->assertJsonCount(5, 'data.types');
    }

    public function test_admin_creates_renames_deactivates_and_orders_measurements(): void
    {
        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin);

        $this->postJson('/api/admin/measurement-types', ['name' => ' Panturrilha '])->assertCreated()
            ->assertJsonPath('data.6.name', 'Panturrilha')
            ->assertJsonPath('message', 'Medida criada.');
        $this->postJson('/api/admin/measurement-types', ['name' => 'Cintura'])->assertJsonValidationErrors('name');

        $arm = $this->type('braco');
        $this->putJson("/api/admin/measurement-types/{$arm->id}", ['name' => 'Braço direito', 'is_active' => false])->assertOk()
            ->assertJsonPath('data.2', ['id' => $arm->id, 'name' => 'Braço direito', 'is_active' => false]);
        $this->assertSame('braco', $arm->fresh()->slug);

        $ids = MeasurementType::orderBy('sort_order')->pluck('id')->all();
        $reversed = array_reverse($ids);
        $this->putJson('/api/admin/measurement-types/order', ['ids' => $reversed])->assertOk()
            ->assertJsonPath('data.0.name', 'Panturrilha');
        $this->putJson('/api/admin/measurement-types/order', ['ids' => array_slice($ids, 1)])->assertJsonValidationErrors('ids');
        $this->putJson('/api/admin/measurement-types/order', ['ids' => [...array_slice($ids, 1), $ids[1]]])->assertJsonValidationErrors('ids.6');
    }

    public function test_only_admins_manage_measurements(): void
    {
        $this->getJson('/api/admin/measurement-types')->assertForbidden();
        $this->postJson('/api/admin/measurement-types', ['name' => 'Panturrilha'])->assertForbidden();
    }

    public function test_export_includes_and_deleting_the_account_removes_body_data(): void
    {
        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 80])->assertOk();
        $this->putJson('/api/body-measurements/2026-12-05', ['values' => [$this->type('cintura')->id => 84]])->assertOk();

        $this->getJson('/api/profile/export')
            ->assertJsonPath('body_weights.0', ['date' => '2026-12-05', 'weight_kg' => 80])
            ->assertJsonPath('body_measurements.0', ['date' => '2026-12-05', 'measurement' => 'Cintura', 'value_cm' => 84]);

        $this->deleteJson('/api/profile', ['password' => 'senha1234'])->assertOk();
        $this->assertDatabaseCount('body_weights', 0);
        $this->assertDatabaseCount('body_measurements', 0);
        $this->assertDatabaseCount('measurement_types', 6);
    }

    public function test_read_only_while_impersonating(): void
    {
        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin)->postJson("/api/admin/users/{$this->user->id}/impersonate", ['reason' => 'Conferir o peso'])->assertOk();

        $this->putJson('/api/body-weights/2026-12-05', ['weight_kg' => 80])->assertForbidden();
        $this->getJson('/api/body-weights')->assertOk();
    }
}
