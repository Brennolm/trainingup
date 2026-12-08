<?php

namespace App\Console\Commands;

use App\Services\FoodImporter;
use Illuminate\Console\Command;
use RuntimeException;

/** Adds the groups and foods of the reviewed files that are not in the base yet (never overwrites admin edits). */
class ImportFoods extends Command
{
    protected $signature = 'foods:import';

    protected $description = 'Import new food groups and foods (TACO + reviewed selection) from database/data';

    public function handle(FoodImporter $importer): int
    {
        try {
            $result = $importer->import(
                database_path('data/food-groups.csv'),
                database_path('data/taco.csv'),
                database_path('data/foods.csv'),
            );
        } catch (RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->info("Food groups created: {$result['groups']}; foods created: {$result['foods']}.");

        return self::SUCCESS;
    }
}
