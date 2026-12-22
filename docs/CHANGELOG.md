# Changelog

**Fase atual:** 11 — "Hoje" e consistência e 12 — Reavaliação, feitas juntas a pedido do Brenno, publicadas em 2026-12-21. Fase 10 publicada em 2026-12-08. Fase 9 publicada em 2026-12-08. Fase 8 publicada (imagens da 8.1 em validação por um profissional). Fases 3 a 7 publicadas em 2026-11-22.

## 2026-12-21
- Fases 11 e 12 — "Hoje" e consistência + Reavaliação (feitas juntas a pedido do Brenno; testadas pelo Brenno localmente; publicadas em 2026-12-21):
  - **Hoje completo (SPEC 6.4):** saudação e data, avisos (sincronização pendente e reavaliação), Treino do dia, Refeições do dia, questionário, Peso de hoje e o card novo **Consistência da semana** (treinos e refeições com barra, link "Ver semanas anteriores" para Progresso → Consistência). Quem não registra treino nem marca refeição não vê o card.
  - **Progresso → Consistência** (`/progresso?aba=consistencia`): as últimas 8 semanas (segunda a domingo), da mais nova para a mais antiga. Treinos: dias com treino (sessão completa ou "Treino feito") / treinos por semana do plano em uso, a partir da semana do primeiro treino registrado. Dieta: refeições marcadas "Comi" / refeições do plano em uso nos dias até hoje, só nas semanas com algum check. Conta também o que ainda espera envio no aparelho e abre sem internet.
  - **Aviso de reavaliação no Hoje (SPEC 5.10):** 4 semanas depois do último plano gerado (treino ou dieta) ou peso registrado desde então ±3 kg do peso usado no plano. Diz o motivo (semanas e variação de peso na unidade da pessoa) e oferece "Atualizar meus dados", "Refazer o questionário" e "Agora não" (esconde por 7 dias neste aparelho). Só para quem concluiu o questionário e não está bloqueado pela triagem. Limites em **Admin → Parâmetros → Reavaliação**.
  - **Meus dados → "Gerar um novo plano?":** quem já teve plano gerado, ao salvar uma seção, pode gerar de novo o treino e a dieta (os atuais vão para o histórico); se um falhar, a mensagem diz qual.
  - **Treino → Meu plano:** "Gerar de novo com minhas respostas" no plano gerado (a dieta já tinha).
  - **Planos anteriores** (`/treino/planos`, `/dieta/planos`): todos os planos, do mais novo ao mais antigo, com data, tipo (gerado ou montado por você), "Em uso" e um resumo (treinos por semana e nomes; calorias e refeições por tipo de dia). Abrir um mostra o plano completo só para ver, com **"Usar este plano"** para voltar a usá-lo (escolha do Brenno). Ver como usuário: sem o botão.
  - API: `GET /api/reassessment`, `GET /api/workout-plans/history`, `GET /api/workout-plans/{id}`, `GET /api/diet-plans/history`, `GET /api/diet-plans/{id}`. `GET /api/workout-plans` e `GET /api/diet-plans` passam a oferecer o plano gerado em uso (antes, sempre o mais novo). Parâmetros novos: `reassessment.weeks` e `reassessment.weight_change_kg`. Sem mudança no banco. Testes: 277 no backend, 310 no frontend.
- Conta demo local para testar: `php artisan db:seed --class=DemoSeeder` (só no ambiente local; recria a conta com questionário, planos atuais e antigos, treinos, checks e pesos que disparam a reavaliação). E-mail e senha ficam no próprio seeder.
- CHANGELOG: a linha da fase 10 ainda dizia "não publicada"; corrigida (publicada em 2026-12-08).

## 2026-12-08
- Dieta: com IMC ≥ 30, o metabolismo basal usa o **peso ajustado** (peso de referência + 25% do excesso; parâmetro `bmr.adjusted_excess_pct` no admin). Antes usava o peso real e superestimava as calorias de quem tem muita gordura (ex.: 115 kg, 1,71 m: 2.882 → ~2.450 kcal para perder gordura). "Como calculamos" mostra o peso ajustado. Planos já gerados só mudam ao gerar de novo.
- Fase 10 — Dieta (10.1 a 10.8 feitas juntas a pedido do Brenno; publicada em 2026-12-08):
  - **10.1 Base de alimentos:** importa a TACO 4ª ed. (592 alimentos com dados, valores por 100 g) e uma lista revisável de 87 alimentos em 8 grupos de equivalência (pães, cereais e tapiocas; arroz, massas e tubérculos; feijões e leguminosas; carnes, ovos e proteínas; leites, iogurtes e queijos; verduras e legumes; frutas; gorduras e oleaginosas), com porção de referência, medida caseira e fator cru dos cozidos. Leite integral e desnatado entram como alimentos do admin (valores típicos de rótulo). **Admin → Alimentos** (`/admin/alimentos`): busca, filtro por grupo, cadastrar e editar alimentos, criar, renomear, ordenar e desativar grupos. **Meus alimentos** (`/dieta/meus-alimentos`): a pessoa cadastra um alimento com os valores do rótulo (porção, calorias, macros, fibras e sódio opcionais); só ela vê e pode usar no plano manual.
  - **Questionário → Alimentação:** no lugar do "Em breve", "Alimentos que você não come", por grupo (opcional; o que as restrições já tiram não aparece). O Resumo mostra quantos foram marcados.
  - **10.2 Moldes de refeição** (`/admin/moldes-de-refeicao`): um molde para 3, 4, 5 e 6 refeições, versionado como os de treino. Cada refeição tem nome, parte das calorias do dia (somando 100%) e de 1 a 8 vagas (grupo + alimento preferido opcional).
  - **10.3 Cálculo (SPEC 5.2):** Mifflin-St Jeor, fator de atividade, ajuste do objetivo com as travas (mínimo por sexo, déficit máximo, nunca abaixo do basal), proteína por objetivo (peso de referência com IMC ≥ 30), gordura por kg com piso de 20% e carboidrato no restante. Treino/descanso: dia de treino +10% e a média da semana igual. Tudo pelos Parâmetros.
  - **10.4 Geração do plano:** "Gerar meus planos" gera o treino **e a dieta**; a tela final mostra as calorias por dia e o número de refeições (com "Tentar de novo" para cada um). **Dieta → Meu plano** (`/dieta`): total do dia contra as metas, refeições com alimentos, gramas, medida caseira e kcal/macros, seletor dia de treino/descanso (abre no tipo de hoje), "Como calculamos", alternar entre o plano gerado e o manual e "Gerar de novo com minhas respostas".
  - **10.5 Trocas:** "Trocar" (só no plano gerado) oferece os alimentos do mesmo grupo que a pessoa pode comer, já na quantidade com as mesmas calorias.
  - **10.6 Plano manual** (`/dieta/plano-manual`): igual todos os dias ou dia de treino + dia de descanso; até 8 refeições com qualquer alimento da base ou próprio (busca sem acento), quantidades em gramas, totais contra as metas. Começa do plano em uso (cópia do gerado ou o manual).
  - **10.7 Check diário:** **Dieta → Hoje** e o card **Refeições do dia** no Hoje: "Comi / Não comi" por refeição (tocar de novo desfaz), funciona sem internet pela mesma fila do treino.
  - **10.8 Lista de compras:** **Dieta → Compras**: uma semana do plano em uso (dias de treino e de descanso pelos dias de treino), somada por alimento e agrupada pela categoria da TACO; cozidos mostram também quanto comprar cru (≈); unidades para ovo e pão. Marcar como comprado fica salvo no aparelho.
  - O plano alimentar fica salvo no aparelho e abre sem internet, com aviso. Ver como usuário: tudo aparece sem os botões de ação. Exportar dados inclui planos alimentares, alimentos próprios e checks; excluir a conta apaga tudo. Admin → Métricas: "Planos alimentares gerados".
  - API: `GET /api/foods`, `GET /api/food-groups`, `GET|POST /api/my-foods`, `PUT|DELETE /api/my-foods/{id}`, `GET /api/diet-plans`, `GET /api/diet-plans/current`, `GET /api/diet-plans/targets`, `POST /api/diet-plans/generate`, `PUT /api/diet-plans/manual`, `POST /api/diet-plans/{id}/activate`, `GET /api/diet-plan-items/{id}/alternatives`, `PATCH /api/diet-plan-items/{id}`, `GET /api/meal-checks`, `PUT /api/meal-checks/{data}/{refeição}`, `GET|POST /api/admin/foods`, `PUT /api/admin/foods/{id}`, `GET|POST /api/admin/food-groups`, `PUT /api/admin/food-groups/{id}`, `PUT /api/admin/food-groups/order`, `GET /api/admin/meal-templates`, `GET /api/admin/meal-templates/{refeições}/versions`, `PUT /api/admin/meal-templates/{refeições}`. Comando `php artisan foods:import`. Banco: `food_groups`, `foods`, `meal_templates`, `diet_plans`, `diet_plan_days`, `diet_plan_meals`, `diet_plan_items`, `meal_checks`, `questionnaires.excluded_foods`. Testes: 269 no backend, 277 no frontend.
- Fase 9 — Peso e medidas (publicada em 2026-12-08; testada pelo Brenno localmente):
  - **Progresso** (`/progresso`) com as abas Peso, Medidas e Cargas (a mesma evolução de cargas de Treino → Histórico). Consistência fica para a fase 11.
  - **Peso:** lançar o peso de um dia (hoje por padrão; um por dia, salvar de novo substitui), na unidade da pessoa (kg ou lb). Resumo com peso atual, média de 7 dias e variação total desde o primeiro lançamento. Gráfico com a média móvel de 7 dias em destaque (linha) e o peso de cada dia (pontos), eixo por data, período de 30 dias, 90 dias, 1 ano ou tudo, detalhes ao tocar num ponto e opção de ver em tabela. Lista dos lançamentos com editar e excluir.
  - **Medidas (opcional):** lançar as medidas de um dia (só as preenchidas; esvaziar uma remove), em cm ou em polegadas para quem usa ft/in. Gráfico e variação por medida, lista por dia com editar e excluir.
  - **Hoje → Peso de hoje:** lançamento rápido, com o último peso como referência; depois mostra o peso do dia com "Alterar" e "Ver evolução".
  - **Sem internet:** peso e medidas entram na mesma fila do treino (aparecem na hora e são enviados quando a conexão volta; o aviso de pendências agora diz "registros", sem "de treino"). Os dados ficam salvos no aparelho e abrem offline, com aviso.
  - **Admin → Medidas** (`/admin/medidas`): criar, renomear, ordenar (subir/descer) e desativar medidas. Começa com as 6 da SPEC (cintura, pescoço, braço, peito, quadril, coxa). Na barra inferior do celular, o menu do admin (8 itens) rola para o lado.
  - Ver como usuário: Peso e Medidas aparecem sem os formulários e botões de ação. Exportar dados inclui pesos e medidas; excluir a conta apaga tudo.
  - API: `GET /api/body-weights`, `PUT|DELETE /api/body-weights/{data}`, `GET /api/body-measurements`, `PUT /api/body-measurements/{data}`, `GET|POST /api/admin/measurement-types`, `PUT /api/admin/measurement-types/{id}`, `PUT /api/admin/measurement-types/order`. Banco: `measurement_types`, `body_weights`, `body_measurements`. Testes: 226 no backend, 247 no frontend.
- Hoje → card "Treino do dia" (adiantado da fase 11 a pedido do Brenno; publicado em 2026-12-08):
  - Com plano: o treino do dia da semana (nome e lista de exercícios como no Meu plano, "Iniciar treino" e "Treino feito") no lugar de "Respostas salvas". Já treinou hoje (inclusive check feito sem internet): "Treino de hoje feito!". Sessão em andamento no aparelho: "Continuar treino". Dia sem treino: descanso e o próximo treino da semana. Ficha sem dias da semana: escolher qual treino iniciar.
  - Testes: 214 no backend, 221 no frontend.
- Ajuste da fase 8 — dia "Puxar" em casa sem equipamento (publicado em 2026-12-08, commit 6f06b4a; imagens geradas e conferidas):
  - 3 exercícios novos sem equipamento: remada invertida embaixo da mesa, remada com toalha na porta e elevação em Y deitado no chão (a base vai para 166). Os planos de 5× e 6× de quem treina em casa sem equipamento passam a ter costas no dia Puxar.
  - Nota de segurança por exercício ("Segurança"): campo no admin, mostrada na biblioteca e na sessão de treino.
  - Questionário → Treino: em casa sem equipamento marcado, sugere um elástico ou barra fixa de porta.
  - Banco: `exercises.caution`. Testes: 214 no backend, 212 no frontend.

## 2026-12-07
- Fases 8.4 a 8.7 — Meu plano, registro, offline e histórico (feitas juntas a pedido do Brenno; testadas pelo Brenno localmente; publicadas em 2026-12-07):
  - **8.4 Meu plano:** Treino abre na aba "Meu plano": plano em uso (gerado ou ficha manual), treinos da semana com o de hoje destacado, cada exercício com imagem, séries × repetições e descanso, e o cardio sugerido. "Trocar" (só no plano gerado) oferece exercícios do mesmo padrão e grupo que servem para a pessoa (equipamento, nível e lesões atuais). Sem plano: "Gerar meu plano" (questionário concluído), "Responder o questionário" ou o aviso de bloqueio, e sempre "Montar ficha manual".
  - **Ficha manual** (`/treino/ficha`): de 1 a 7 treinos com nome e dia da semana opcional (sem repetir), de 1 a 12 exercícios da base por treino (busca e filtro por grupo), séries, faixa de repetições, descanso e carga-alvo opcional (na unidade da pessoa); subir, descer e remover. Começa da ficha existente ou de uma cópia do plano gerado. Salvar deixa a ficha em uso; dá para alternar entre o plano gerado e a ficha.
  - **8.5 Registro:** "Iniciar treino" abre a sessão em tela cheia: um exercício por vez, "última vez" do exercício, séries já preenchidas com a última sessão (ou a carga-alvo e o mínimo de repetições), aviso para subir a carga quando todas as séries chegaram ao topo da faixa, marcar a série inicia o descanso (+15 s, pular, vibra no fim), adicionar série, recorde pessoal na hora, cardio dentro da sessão e observação. Ao finalizar, séries preenchidas sem ✓ geram a pergunta "Contar como feitas?"; depois, resumo com duração, volume, séries e recordes. "Treino feito" registra o check rápido do dia, e o cardio pode ser registrado sozinho.
  - **8.6 Offline:** o plano fica salvo no aparelho (com "última vez") e abre sem internet, com aviso. A sessão em andamento é salva no aparelho a cada toque (fechar o app não perde nada; ao voltar, retoma ou pergunta se quer descartar para começar outro treino). Sessões, checks e cardio vão para uma fila com o UUID gerado no aparelho, enviada ao abrir o app, ao voltar a conexão e antes de sair da conta; o Hoje, o Meu plano e o Histórico mostram quantos registros aguardam envio. Sair da conta e excluir a conta apagam os dados do aparelho.
  - **8.7 Histórico:** Treino → Histórico → Sessões: calendário do mês com os dias treinados e a lista de sessões, checks e cardio; tocar numa sessão mostra séries, recordes, cardio e observação. Cargas: escolher um exercício mostra os recordes (maior carga e melhor série) e o gráfico da maior carga por treino, com detalhes ao tocar num ponto e opção de ver em tabela.
  - Admin → Métricas: "Sessões registradas" passa a contar. Exportar dados inclui sessões (com séries) e cardio; excluir a conta apaga tudo.
  - API: `GET /api/workout-plans`, `GET /api/workout-plans/current`, `PUT /api/workout-plans/manual`, `POST /api/workout-plans/{id}/activate`, `GET /api/workout-plan-exercises/{id}/alternatives`, `PATCH /api/workout-plan-exercises/{id}`, `GET /api/workout-sessions`, `GET|PUT /api/workout-sessions/{uuid}`, `PUT /api/cardio-logs/{uuid}`, `GET /api/exercise-progress`, `GET /api/exercise-progress/{exercise}`. Banco: `workout_plan_exercises.target_load_kg`, `workout_sessions`, `session_sets`, `cardio_logs`. Testes: 212 no backend, 210 no frontend.
- Fase 8.3 — Geração do plano de treino (publicada em 2026-12-07; testada pelo Brenno localmente):
  - Questionário → Treino: no lugar do "Em breve", pergunta os equipamentos conforme o local (academia de prédio: polia, máquinas, barra fixa; em casa: halteres, elástico, kettlebell, barra fixa, banco; academia completa não pergunta) e as lesões ou limitações (ombro, cotovelo, punho, lombar, pescoço, quadril, joelho, tornozelo). O Resumo e Meus dados mostram os dois. Quem concluiu antes precisa responder de novo o passo Treino para gerar o plano.
  - "Gerar meus planos" conclui o questionário e gera o plano de treino (SPEC 5.5): molde atual da frequência e do objetivo, exercícios filtrados por nível, equipamento e contraindicações, quantidade pelo tempo, séries/repetições/descanso pelos parâmetros, dias da semana escolhidos e cardio sugerido. A tela final confirma ("N treinos por semana (dias)") e oferece "Tentar de novo" se a geração falhar. Ver o plano fica para a 8.4.
  - Gerar de novo deixa o plano anterior no histórico (inativo). O plano guarda a versão do molde e a versão do questionário usadas.
  - Admin → Parâmetros → Treino: novo grupo Cardio (vezes por semana e duração por objetivo). Métricas: "Planos gerados" passa a contar os planos de treino.
  - Exportar dados inclui os planos de treino; excluir a conta apaga os planos.
  - API: `POST /api/workout-plans/generate`. Banco: `questionnaires.equipment/injuries`, `workout_plans`, `workout_plan_days`, `workout_plan_exercises`. Testes: 191 no backend, 168 no frontend.

## 2026-11-23
- Fase 8.2 — Moldes de treino e parâmetros (publicada em 2026-12-06; testada pelo Brenno localmente):
  - Painel admin → Moldes (`/admin/moldes-de-treino`): 15 moldes, um por frequência (2× a 6×) e objetivo. Cada dia tem nome e de 4 a 7 vagas em ordem de prioridade; a vaga é um padrão de movimento com grupo muscular opcional (obrigatório nos isolados). Subir, descer, remover e adicionar vagas; salvar cria uma nova versão (a anterior fica intacta) e há histórico de versões. Salvar sem mudança não cria versão.
  - Moldes iniciais em `backend/database/data/workout-templates.json`, importados uma vez por ambiente (versão 1); um teste garante que toda vaga tem exercício no catálogo.
  - Parâmetros → nova seção "Treino": séries por nível, repetições por objetivo, descanso (compostos e isolados) e exercícios por sessão conforme o tempo. Mínimo nunca acima do máximo (front e back).
  - Menu do admin com 7 itens (rótulo curto "Moldes").
  - Banco: `workout_templates`. Testes: 167 no backend, 167 no frontend.

## 2026-11-22
- Fase 8.1 — Base de exercícios (publicada em 2026-11-23, commit 070bd3b; imagens em validação por um profissional):
  - 163 exercícios para revisão (121 iniciais + 42 lacunas achadas comparando com o catálogo do RepCount) em `backend/database/data/exercises.csv` (guia em `docs/data/README.md`), importados uma vez por ambiente; comando `php artisan exercises:import`.
  - Painel admin → Exercícios: busca, criar, editar e desativar (grupo principal e secundários, padrão de movimento, equipamentos, nível, contraindicações).
  - Treino → Exercícios: biblioteca com busca e filtros por grupo muscular e equipamento, detalhes e aviso de lesões, 4, 10, 20 ou 50 exercícios por página à escolha da pessoa (padrão 4, lembrado no aparelho; busca e filtros voltam para a página 1; componente `Pagination` também usado no admin de usuários). "Meu plano" e "Histórico" aparecem como "Em breve".
  - Imagem de exemplo por exercício (posição inicial e final lado a lado): envio, troca e remoção no admin, com redução no navegador antes do envio; aparece na lista e nos detalhes. Arquivos no servidor da API (sem S3).
  - Imagens que vão junto com o código em `backend/database/data/exercise-images/`, ligadas aos exercícios por `php artisan exercises:images` (roda no `deploy:finalize`, sem sobrescrever imagens enviadas no admin).
  - Gerador local `php artisan exercises:generate-images` (API da OpenAI, qualidade média por padrão): monta o prompt de cada exercício a partir de `backend/database/data/exercise-image-specs.json` (posição inicial, movimento até a posição final, equipamento, ângulo e regra de técnica dos 163 exercícios), gera só as que faltam (`--force` refaz, `--dry-run` só mostra os prompts) e já liga as imagens.
  - Fundo da academia, modelo oficial e foto base de mãos vazias em `docs/brand/academia/`.
  - Componente `Select`; a barra inferior aceita 6 itens (menu do admin).
  - Banco: `exercises` (com `image_path`). Testes: 160 no backend, 161 no frontend (na publicação da 8.1).
- Fase 7 — Admin base (publicada em 2026-11-22, commit 9b67314; testada pelo Brenno localmente):
  - Painel em `/admin` (só `role = admin`, link no Perfil), com menu próprio: Métricas, Usuários, Alertas, Parâmetros.
  - Usuários: busca, status, cadastro e último acesso. "Ver como usuário" pede o motivo, abre o app da pessoa em modo somente leitura (bloqueado no backend) com a faixa "Você está vendo como {nome} — Sair" e termina sozinho em 60 min. Aba "Registro de acessos"; os acessos aparecem na exportação de dados da pessoa.
  - Métricas: contas, e-mail confirmado, ativos em 7 dias, cadastros em 7/30 dias, questionários concluídos e bloqueados; planos e sessões "Em breve".
  - Alertas: erros inesperados, falhas de backup, deploy e e-mail; repetições agrupadas; marcar como resolvido.
  - Parâmetros de cálculo da dieta (SPEC 5.2) editáveis, com padrão, limites e "Restaurar padrões"; tabela de fator de atividade aprovada.
  - Comando `php artisan user:make-admin <email>`.
  - Banco: `users.last_seen_at`, `admin_impersonation_logs`, `admin_alerts`, `app_settings`. Testes: 139 no backend, 148 no frontend.
- Fase 6 — Questionário e triagem (publicada em 2026-11-22, commit cf56260; testada pelo Brenno localmente; textos do PAR-Q a revisar):
  - `/questionario`: consentimento de dados de saúde no início, 6 partes (Sobre você, Saúde, Rotina, Objetivo, Treino, Alimentação) e Resumo, com barra de progresso. Cada passo é salvo ao continuar e o questionário retoma de onde parou.
  - Saúde: PAR-Q (7 perguntas), gestante/lactante (só sexo feminino) e condições clínicas. Qualquer "sim" bloqueia os planos gerados, com mensagem respeitosa e caminho para os planos manuais. Respostas criptografadas no banco.
  - Resumo com "Editar" por parte, aceite de "sugestão e estimativa" e "Gerar meus planos" (os planos chegam nas fases 8 e 10). Equipamentos/lesões e alimentos que não come aparecem como "Em breve".
  - Perfil → Meus dados: respostas por parte, edição de uma parte por vez, retificação da saúde com confirmação explícita e histórico, "Refazer questionário" (nova versão já preenchida).
  - Hoje: convite para responder, progresso do rascunho, "planos chegando" ou aviso de bloqueio.
  - Exportar dados inclui todas as versões, a triagem e as retificações; excluir conta apaga tudo.
  - Banco: `questionnaires` (versionado), `health_screenings`, `health_screening_rectifications`. Testes: 124 no backend, 138 no frontend.
- Fase 3 — LGPD (publicada em 2026-11-22, commit 4f2ef2e; testada pelo Brenno localmente; textos são rascunho, revisar com advogado antes de cobrar):
  - Páginas Termos de Uso, Política de Privacidade (com acesso de suporte em leitura) e Política de Cookies, versão `2026-11-22`, no lugar de "Em breve".
  - Perfil → Privacidade: exportar meus dados (JSON), Meus consentimentos (versão, data e IP), links dos documentos e excluir conta (apaga tudo na hora; senha ou EXCLUIR + código do 2FA).
  - Nova versão dos textos pede novo aceite antes de usar o app.
- Fase 5 — Verificação em duas etapas (publicada em 2026-11-22, commit e513206; testada pelo Brenno localmente):
  - Perfil → Segurança: ativar (senha → QR code do app autenticador + chave manual → primeiro código), 8 códigos de recuperação de uso único (copiar/baixar, mostrados uma vez), gerar novos códigos, desativar (senha + código do app ou de recuperação).
  - Login com e-mail/senha pede o código em `/entrar/codigo` (ou um código de recuperação); expira em 10 min e após 5 erros. Login pelo Google não pede.
  - Banco: `two_factor_secret` (criptografado), `two_factor_recovery_codes` (hashes), `two_factor_confirmed_at` em `users`.
- Fase 4 — Login com Google (publicada em 2026-11-22, commit f8778ce; credenciais do Google Cloud no `.env` local e do servidor; app em modo "Em teste" no Google):
  - "Continuar com Google" em Entrar e Criar conta; conta existente com o mesmo e-mail é vinculada automaticamente; e-mail novo vai para "Completar cadastro" (nascimento + aceite, bloqueio de menor de 18) e só então a conta é criada.
  - Perfil → Segurança: vincular/desvincular Google (exige senha para desvincular) e criar/alterar senha.
  - Banco: `users.google_id`, senha opcional. Testes: 69 no backend, 101 no frontend.
- Fase 2 — Cadastro e login (e-mail):
  - API (Sanctum SPA, cookie): cadastro, login (manter conectado por padrão), sair, verificação por código de 6 dígitos (15 min, 5 tentativas, reenvio após 60 s, guardado só como hash), esqueci/redefinir senha (link para o app), bloqueio de menores de 18, perfil (nome, nascimento) e preferências (tema, kg/lb, cm/ft-in).
  - Banco: tabela `plans` com `free`, campos de perfil em `users`, `email_verification_codes`, `consents` (aceite de Termos e Privacidade com versão, data e IP).
  - Limite de tentativas em login, cadastro, códigos e recuperação de senha; mensagens da API em pt-BR; e-mails com a identidade da marca (HTML + texto).
  - App: telas Entrar, Criar conta (requisitos de senha ao vivo), Verificar e-mail (envio automático no 6º dígito, contagem para reenviar), Esqueci/Redefinir senha, "Hoje" provisória, Perfil; proteção de rotas; tema sincronizado com a conta.
  - E-mail: `noreply@trainingup.com.br` via SMTP da Hostinger; DNS com SPF, DKIM e DMARC confirmados.
  - Testes: 50 no backend, 87 no frontend; fluxo completo validado no navegador (cadastro → código → Hoje → perfil → sair → entrar) e em produção (cadastro, envio do código, sessão entre `trainingup.com.br` e `api.trainingup.com.br`, cookie seguro).
- Fase 1 — Landing page:
  - Página única conforme SPEC 6.1: cabeçalho fixo (menu no celular), hero com mockup do app, dois produtos, como funciona, 6 recursos, instalação (iPhone/Android + botão "Instalar agora" quando o navegador permite), FAQ, chamada final e rodapé com links legais, contato e aviso de "sugestão e estimativa".
  - Aviso de cookies na primeira visita; páginas provisórias "Em breve" para `/entrar`, `/criar-conta`, `/termos`, `/privacidade`, `/cookies`.
  - SEO: título, descrição, canonical, Open Graph/Twitter com imagem 1200×630 gerada da marca, `robots.txt`, `sitemap.xml`.
  - Desempenho: fontes com URL fixa e pré-carregadas; vitrine `/design` carregada sob demanda. Lighthouse mobile em produção: desempenho 99, acessibilidade 100, boas práticas 100, SEO 100.
  - Rolagem suave nas âncoras (desligada com "reduzir movimento").
  - `tailwind-merge` no `cn()` (corrige conflitos de classes em botões); variante de botão `inverse`.
  - Testes: landing, rotas, aviso de cookies, instalação, `cn` (43 no frontend).

## 2026-11-21
- Fase 0.3 entregue — produção no ar (trainingup.com.br e api.trainingup.com.br):
  - Git da Hostinger plugado na branch `deploy`, PHP 8.4 no site, Cron do agendador ativo; fluxo push → testes → deploy → pós-deploy validado de ponta a ponta.
  - Correções: ordem do pós-deploy no primeiro deploy (migrar antes de limpar o cache do banco) e pasta `resources/views` versionada.
  - Servidor preparado: subdomínio `api`, SSL, banco MariaDB, `.env` de produção (senha colocada pelo Brenno).
  - GitHub Actions: testes de frontend e backend em todo push/PR; na `main`, publica site + API prontos na branch `deploy`.
  - `.htaccess` do site (HTTPS, sem www, SPA, cabeçalhos de segurança, cache) e da API (só `public/`, bloqueios, só no subdomínio).
  - Comandos `deploy:finalize` (migrações/caches por versão) e `backup:database` (diário, 7 dias), agendados com a fila em `routes/console.php`, com testes.
  - `docs/DEPLOY.md`.
- Fase 0.2 entregue:
  - Monorepo com `/frontend` (React 19 + Vite 8 + TypeScript) e `/backend` (Laravel 13, API-only, Sanctum instalado).
  - Design system: tokens de cor (temas escuro/claro), tipografia Barlow/Barlow Condensed auto-hospedada, componentes Button, Input, Card, Modal, Tabs, Toast, BottomNav, Sidebar, ThemeToggle, Logo; vitrine em `/design`.
  - Tema escuro padrão, claro alternável, persistido em localStorage (sem piscar na carga).
  - i18n (react-i18next) com `pt-BR.json`; backend com locale `pt_BR`.
  - PWA instalável: manifest, service worker (Workbox), ícones 64/192/512, maskable, apple-touch e favicon gerados da logo.
  - Logo com o nome convertido em contornos; script `npm run brand`.
  - Lint/format: oxlint + Prettier (frontend), Pint (backend); `.editorconfig` e `.gitattributes` (LF).
  - Backend: `GET /api/health` com teste.
  - Testes do frontend: Vitest + Testing Library (20 testes: tema, botão, campo, navegação, modal, abas, aviso, traduções).
  - Portas locais fixas: frontend 5180, backend 8010.
- Fase 0.1 concluída: identidade visual escolhida (conceito A · Brasa). Arquivos em `docs/brand/`.
- Documentação inicial: `docs/SPEC.md`, `CLAUDE.md`, `docs/DECISIONS.md`.
