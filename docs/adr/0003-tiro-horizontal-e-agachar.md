# Trocar mira 360° com ricochete por tiro horizontal e agachar

Nos testes iniciais, a mira em 360° exigia um segundo joystick no celular (concorrendo com o botão de salto no mesmo polegar) e segurar-e-soltar no mouse, gerando atraso e disparos acidentais. Abandonamos a mira 360° e o ricochete em favor de disparos estritamente horizontais (tiro alto em pé e tiro baixo agachado), com dois botões diretos na direita no celular (Atirar e Pular) e teclado completo opcionalmente assistido por clique no desktop.

A profundidade tática passa a vir do contraste alto/baixo: agachar imobiliza o John mas desvia de tiros altos mesmo no corredor aberto, mesas bloqueiam apenas tiros baixos e protegem quem agacha, caixas dão cobertura total, e a granada usa carregamento por tempo no próprio botão de tiro. Terroristas mantêm o primeiro disparo em pé e agacham se o John permanecer agachado no aberto, e os atiradores da corrida final combinam tiros altos e baixos.

## Revisão — Andar agachado e aterrissagem amortecida

Nos ajustes de modelagem de combate e furtividade (tickets 19–23), reconsideramos a imobilidade estrita ao agachar: permitir **andar agachado lentamente a 40% da velocidade máxima** (`0,20` largura de tela/s, com zona inferior deliberada `moveY <= -0,55` no joystick touch) melhora o micro-posicionamento atrás de mesas e em cima de caixas e apoia aproximações furtivas, sem quebrar os duelos 1v1 (já equilibrados pela cadência agachada de `0,42 s`, colete agachado e contra-ataque rápido da IA em `0,50 s`). Segurar para baixo ao aterrissar de um salto também passa a realizar uma **aterrissagem amortecida silenciosa** (0 de ruído mesmo descalço).
