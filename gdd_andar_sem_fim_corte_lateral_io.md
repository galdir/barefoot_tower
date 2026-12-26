# Conceito de Jogo: "Andar Sem Fim" (Título Provisório)

## 1. Visão Geral
Um jogo online multiplayer de sobrevivência em ritmo `.io`, com visão em **corte lateral (2D side-view)**, projetado para celular e inspirado na tensão e no caos de *Duro de Matar 1*. O jogo funciona em **ciclos contínuos de 5 minutos** com entrada livre (*drop-in / drop-out*): qualquer jogador pode entrar a qualquer momento, mas a rodada culmina em uma corrida final cinematográfica.

* **A Grande Virada (Assimetria Perceptual):** Todo jogador se vê na própria tela como o **Herói** (regata branca, descalço) e vê **todos os outros jogadores como Terroristas** (misturados aos bots da IA). Você nunca tem certeza se acabou de atirar em um bot ou em um amigo.
* **Visão em Corte Lateral:** O prédio aparece como uma "casa de bonecas" cortada ao meio, permitindo ver vários andares empilhados simultaneamente, acompanhar a verticalidade da escalada e exibir a fuga pela fachada sem cortes de câmera.
* **Objetivo:** Sobreviver o máximo de tempo possível, dominar armas perigosas e, no último minuto, atravessar o andar final para ser o **único** a alcançar a escada do telhado e escapar com vida.
* **Plataforma Ideal:** Navegador mobile (HTML5 Canvas / WebSockets) com link direto para salas privadas com amigos.

---

## 2. O Ciclo de 5 Minutos (Drop-in / Drop-out)
O prédio opera em rodadas contínuas de 5 minutos que reiniciam automaticamente sem telas de lobby:

* **0:00 – 4:00 (Sobrevivência e Paranoia):**
  * Jogadores entram livremente em andares aleatórios. Quem morre aperta "Tentar de novo" e volta em 1 segundo.
  * Todos coletam armas, enfrentam terroristas (e amigos disfarçados de terroristas) e disputam o tempo vivo e a Metralhadora Única.
* **4:00 – 5:00 (A Corrida Final no Andar Especial):**
  * O alarme do prédio dispara e o acesso ao **Andar Especial** (logo abaixo do telhado) **abre automaticamente para todos** (sem necessidade de cartão de acesso).
  * O Andar Especial é uma área **em obras de 2 níveis** (estilo mezanino, com **andaimes e vigas atravessáveis por baixo** usando o pulo). Todos entram por um lado e precisam atravessar até a **escada do telhado** na extremidade oposta.
* **Clímax Automático no Telhado (Sem Ações Jogáveis):**
  * Assim que o **primeiro jogador** encosta na escada do telhado, o controle trava e dispara a sequência cinematográfica automática (~5 segundos) para todo o servidor, **na mesma visão em corte lateral**:
    1. O vencedor assume visualmente o papel do **John McClane** diante de todos.
    2. Ele **atira para o céu** para assustar os reféns, que voltam correndo por onde vieram.
    3. O **helicóptero do FBI** surge pela lateral metralhando o piso do telhado.
    4. Ele corre para a borda externa, **amarra a mangueira de incêndio** e **pula no vazio** pela lateral do prédio bem quando o C4 explode o topo.
* **Placar de Revelação (5 segundos):**
  * Exibe quem venceu a fuga, quem realmente era quem na partida e destaques rápidos (*Sobrevivente Raiz*, *Maior Traidor* e *Inimigo de Si Mesmo*), carregando em seguida um novo prédio limpo.

---

## 3. Como Funciona a Ilusão Visual & Setas de Alvo
* **Regra de Renderização (Cliente vs. Servidor):**
  * O servidor apenas sincroniza `player_id`, posições e projéteis.
  * No celular de cada jogador: `se entidade.id == meu_id` → desenha o **Herói**; `se entidade.id != meu_id` → desenha um **Terrorista** (idêntico aos bots).
* **Setas na Cabeça (Foco de Caçada):**
  * **Seta Vermelha (Metralhadora Única):** Marca quem está carregando a única metralhadora da fase (mesmo que ela ainda esteja na mão de um bot).
  * **Seta Dourada (Líder de Tempo):** Marca o jogador que está **vivo há mais tempo** na rodada atual.
  * As setas mantêm o ritmo competitivo alto sem quebrar a ilusão visual de terroristas.

---

## 4. Arquitetura Vertical, Pulo Ágil & Obstáculos
Uma faixa vertical com **5 andares comuns** + o **Andar Especial (2 níveis em obras)** + **Telhado** no topo, conectados por apenas 3 elementos verticais:

1. **Escada:** Silenciosa, aberta e com ângulos perigosos para quem sobe (ideal para emboscadas).
2. **Elevador:** Rápido para subir vários andares, mas emite *"ding!"* e abre com 1 segundo de atraso — aviso claro para quem quiser esperar com uma granada ou mira travada.
3. **Duto de Ventilação (Teleporte com Queda pelo Teto):**
   * Funciona como uma entrada rápida em um andar que **derruba o jogador pelo teto** em outro andar e do outro lado do prédio.
   * Sem mecânica lenta de rastejar: ao entrar, o jogador some por ~1,5s; a grade do teto de destino balança e solta poeira por 0,5s antes da queda, permitindo emboscadas e fugas inesperadas.

### Pulo Ágil & Obstáculos de Terreno
* **Pulo Curto e Ágil:** Não permite pular de um andar principal para outro, mas serve para **desviar de tiros rasteiros e granadas rolando**, ultrapassar obstáculos baixos (mesas, caixas) e subir rapidamente nos **andaimes atravessáveis** do Andar Especial.
* **Cacos de Vidro Aleatórios no Chão:** Em cada rodada, trechos aleatórios dos corredores surgem com vidro quebrado (ou aparecem após explosões). Passar andando por cima causa dano leve (ou lentidão breve) e deixa pegadas vermelhas — forçando o jogador a **pular por cima** no meio da correria e dos tiroteios.

---

## 5. Arsenal Enxuto: 3 "Armas Perigosas"
Morte rápida (2 a 3 acertos). Todas as armas têm **fogo amigo e risco real para o próprio atirador**:

1. **Pistola (Padrão):** Disparo preciso com **1 ricochete** em teto, chão ou paredes. Erro clássico: atirar na diagonal em teto baixo e acertar a si mesmo.
2. **Granada:** Arco curto que quica nas paredes/chão e explode após 2 segundos. Letal dentro de elevadores e escadas, mas fácil de errar a quina e explodir no próprio pé.
3. **Metralhadora (Única na Fase):** Começa com um terrorista patrulhando o prédio e cai no chão quando o portador morre. Dispara rajadas rápidas com ricochete caótico — devastadora em corredor reto, extremamente perigosa em espaços apertados. Quem a segura recebe a **seta na cabeça**.

---

## 6. Controles Simples para Celular
Layout minimalista pensado para dois polegares, sem botões flutuantes extras poluindo a tela:

* **Polegar Esquerdo (Movimento & Interação):**
  * Joystick virtual para andar (`Esquerda / Direita`), subir/descer escadas (`Cima / Baixo`) e **Interagir (`Para Cima`)** com elevadores, dutos e armas no chão.
  * *Regras de UX no Touch:*
    * **Ângulo estrito para cima:** A interação só dispara quando o analógico é empurrado bem na vertical, evitando ativações acidentais ao correr.
    * **Separação espacial:** Escadas, elevadores e dutos nunca ficam colados no mesmo ponto.
    * **Feedback visual e trava:** Um ícone discreto `▲` aparece sobre o objeto interagível (`▲ Duto`, `▲ Elevador`, `▲ Metralhadora`), com intervalo de 0,5s ao trocar de arma para evitar trocas repetidas acidentais.
* **Polegar Direito (Ação & Reflexo):**
  * **Área de Mira e Tiro (360°):** Segurar e arrastar aponta a arma exibindo a linha pontilhada com o **primeiro ricochete** no teto, chão ou paredes. Soltar o dedo atira.
  * **Botão de Pulo:** Botão dedicado ao lado da área de mira para saltar balas, granadas, cacos de vidro e plataformas com precisão.

---

## 7. Escopo de Desenvolvimento: v1 (MVP) vs. v2 (Expansão)

| Elemento | v1 (MVP para jogar rápido com amigos) | v2 (Polimento após testes) |
|---|---|---|
| **Mapa & Terreno** | 5 andares + Andar Especial (2 níveis com andaimes) + Telhado; escada, elevador, dutos com queda pelo teto e cacos de vidro aleatórios | Layouts variados por rodada e janelas quebráveis que geram vidro dinâmico |
| **Movimentação** | Andar, pulo ágil (botão direito) e interação para cima (joystick esquerdo) | Animações de rolamento/mergulho visual e partículas de poeira/sangue |
| **Armas** | Pistola, Granada e Metralhadora Única (com ricochete e fogo amigo) | Arremesso de arma vazia e C4 remoto |
| **Combate & Info** | Cones de visão simples nos bots, ondas sonoras visuais e setas na cabeça | Esconderijos de fundo (mesas/portas) e rádio de terroristas |
| **Final (4:00)** | Andar Especial abre aos 4:00 + sequência automática do telhado/mangueira | Variações de clima/iluminação e estatísticas acumuladas por sessão |

* **Stack Sugerida (MVP):** Frontend em HTML5 Canvas / PixiJS (responsivo para celular) + Backend leve com WebSockets (Node.js ou Python/FastAPI) para sincronizar jogadores, bots, projéteis com ricochete e o relógio de 5 minutos.