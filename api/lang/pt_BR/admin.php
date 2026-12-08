<?php

return [
    'forbidden' => 'Área restrita à administração.',
    'impersonation' => [
        'read_only' => 'Modo somente leitura: você está vendo a conta de outra pessoa e não pode alterar nada.',
        'not_allowed' => 'Não é possível ver como esta conta.',
        'started' => 'Você está vendo como :name.',
        'stopped' => 'Você voltou para a sua conta.',
    ],
    'exercises' => [
        'created' => 'Exercício criado.',
        'saved' => 'Exercício salvo.',
        'media' => [
            'image_saved' => 'Imagem enviada.',
            'image_removed' => 'Imagem removida.',
        ],
    ],
    'measurements' => [
        'created' => 'Medida criada.',
        'saved' => 'Medida salva.',
    ],
    'settings' => [
        'range' => 'Informe um valor entre :min e :max.',
        'saved' => 'Parâmetros salvos. Valem para os planos gerados daqui em diante.',
        'min_above_max' => 'O mínimo não pode ser maior que o máximo.',
    ],
    'templates' => [
        'saved' => 'Versão :version salva. Vale para os planos gerados daqui em diante.',
        'unchanged' => 'Nada mudou: o molde continua na versão :version.',
        'days_count' => 'O molde de :frequency treinos por semana precisa ter :frequency dias.',
        'isolation_muscle' => 'Escolha o grupo muscular da vaga de isolado.',
    ],
    'meal_templates' => [
        'meals_count' => 'O molde de :count refeições precisa ter :count refeições.',
        'pct_total' => 'As porcentagens das refeições precisam somar 100% (agora somam :total%).',
        'food_group' => 'O alimento preferido precisa ser do grupo da vaga.',
    ],
    'foods' => [
        'created' => 'Alimento criado.',
        'saved' => 'Alimento salvo.',
    ],
    'food_groups' => [
        'created' => 'Grupo criado.',
        'saved' => 'Grupo salvo.',
    ],
];
