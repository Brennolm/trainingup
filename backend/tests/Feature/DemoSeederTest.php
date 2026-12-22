<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\DemoSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use RuntimeException;
use Tests\TestCase;

/** The local demo account is never created outside the local environment. */
class DemoSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_refuses_outside_local(): void
    {
        $this->assertFalse(app()->environment('local'));

        try {
            $this->seed(DemoSeeder::class);
            $this->fail('DemoSeeder ran outside local.');
        } catch (RuntimeException $e) {
            $this->assertSame('DemoSeeder only runs locally.', $e->getMessage());
        }
        $this->assertFalse(User::where('email', DemoSeeder::DEMO_EMAIL)->exists());
    }
}
