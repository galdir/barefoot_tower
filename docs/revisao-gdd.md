# Revisão do GDD de Barefoot Tower

Registro das respostas confirmadas durante a entrevista. O GDD original aguarda a consolidação ao fim da revisão.

**Objetivo da final.** Chegar primeiro à escada do telhado para salvar os reféns. Na sequência automática de vitória, o vencedor coloca os reféns a salvo e só então salta pela fachada com a mangueira de incêndio para salvar a própria vida.

## Rodada 1 — Estrutura da partida

### Sala e entrada (Q1–Q5)

- Uma sala comporta de um a oito humanos. Uma pessoa pode jogar sozinha.
- A entrada padrão é automática. Os critérios de seleção e o acesso por convite estão na rodada 2.
- Cada jogador usa um apelido único na sala, de até 12 caracteres, com sugestão automática e sem cadastro.
- Durante a sobrevivência, o John desconectado fica imóvel e vulnerável por até cinco segundos. Se não retornar, desaparece e deixa os equipamentos e o cartão no chão. Se estiver desconectado no instante da classificação, fica de fora mesmo durante esses cinco segundos.

### População durante a sobrevivência (Q6–Q7)

- A meta é de 20 personagens nos cinco andares. Com um humano são 19 terroristas. Com oito, são 12.
- Um terrorista morto é substituído após cinco segundos, de preferência fora da vista dos jogadores. A reposição usa equipamentos aleatórios e preserva o limite de três cartões e uma metralhadora.

### Relógio e desfecho (Q8–Q10)

| Fase | Duração |
|---|---|
| Sobrevivência | 240 s |
| Transição automática e largada | 10 s |
| Corrida | Até 50 s |
| Sequência de vitória | 10 s |
| Sequência de derrota | 5 s |
| Placar | 5 s |

A fase jogável termina assim que há vitória ou derrota, sem esperar o relógio chegar a 5:00. Somente uma das duas sequências de encerramento é exibida. O ciclo completo dura no máximo 5 min e 15 s com vitória ou 5 min e 10 s com derrota, incluindo o placar.

Só recebem granada de espectador os participantes da sobrevivência que não se classificaram. Finalistas eliminados e pessoas que chegaram durante a final apenas assistem.

O servidor determina a ordem de chegada pela fração do intervalo de simulação em que cada finalista alcançou a escada. Um empate exato é decidido por sorteio, com um único vencedor.

### Escopo aprovado (Q11)

| Versão | Entrega |
|---|---|
| v0.1 | Cenário, câmera vertical, controles, colisões e pulo |
| v0.2 | Pistola, mira, ricochete, dano e morte |
| v0.3 | Patrulha, perseguição, combate e reposição de terroristas |
| v0.4 | Servidor autoritativo, salas públicas, entrada automática, convite por link e disfarce visual |
| v0.5 | Cinco andares, escadas, elevadores, dutos e vidros |
| v0.6 | Tênis, colete, durabilidade, granada e metralhadora |
| v0.7 | Cartões, cronômetro e transição automática |
| v0.8 | Corredores independentes, obstáculos e condições de vitória |
| v0.9 | Granadas dos espectadores, revelações e placar |
| v1.0 | Sequências finais, áudio, acabamento e balanceamento |

O projeto considera o multiplayer desde a v0.1. Contas, ranking global, progressão persistente, skins, mapas totalmente procedurais, chat, monetização e modos alternativos ficam fora do MVP.

## Rodada 2 — Entrada, salas e continuidade

### Entrada (Q12–Q15)

- A tela inicial exibe o título, um apelido editável já preenchido e o botão **Jogar**.
- Ao tocar em **Jogar**, o jogador entra na sala com mais humanos entre as que têm vaga e ainda não completaram três minutos de rodada. Se nenhuma atender aos critérios, uma nova sala é criada.
- Um botão discreto compartilha o link da sala pública atual para os amigos entrarem na mesma partida.
- Em caso de apelido repetido na sala, o jogo acrescenta um sufixo numérico e respeita o limite de 12 caracteres.

### Continuidade (Q16–Q18)

- Após o placar, os participantes permanecem na sala. A rodada seguinte renova posições, equipamentos e portadores dos cartões.
- A sala é encerrada após 15 segundos consecutivos sem humanos conectados.
- Um finalista desconectado fica parado e vulnerável por até cinco segundos. O relógio segue correndo. Sem reconexão nesse prazo, o finalista é eliminado.

### População e renascimento (Q19–Q21)

- Quando a entrada de um humano exige retirar um terrorista, sai um que esteja fora da visão de todos os jogadores e não tenha cartão nem metralhadora. Se nenhum atender aos critérios, a população pode exceder a meta temporariamente. A próxima morte de terrorista fica sem reposição.
- Ao nascer, o John aparece de preferência longe de inimigos. Por dois segundos, fica invulnerável e os terroristas não o escolhem como alvo. Atacar ou coletar equipamento ou cartão encerra a proteção antecipadamente.
- Durante a sobrevivência, a morte inicia uma animação breve e uma contagem regressiva no local da morte. O John renasce automaticamente três segundos após morrer. A proteção começa no instante do renascimento.

## Rodada 3 — Combate, armas e inventário

Os valores numéricos são parâmetros iniciais de balanceamento para os testes.

### Vida, dano e colete (Q22–Q25)

Johns e terroristas da sobrevivência têm três pontos de vida. Os atiradores da corrida têm apenas um. O HUD mostra três corações. Durante a sobrevivência, a vida perdida só volta ao renascer. Cada finalista também recupera toda a vida ao entrar na corrida.

| Fonte | Dano |
|---|---:|
| Bala de pistola ou metralhadora, direta ou após ricochete | 1 por projétil |
| Granada de combate ou de espectador, perto do centro | 3 |
| Granada de combate ou de espectador, perto da borda | 1 |
| Travessia de vidro descalço | 1 |

Um colete novo tem três pontos de durabilidade. Cada ponto absorve um ponto de dano de projétil ou explosão. O excedente reduz a vida. Uma explosão de três pontos contra um colete com dois consome o colete e tira um coração. O vidro ignora o colete.

### Armas e munição (Q26–Q29)

- Na sobrevivência e na corrida, todo John tem uma pistola permanente com munição infinita, sem recarga e com intervalo mínimo de 0,5 segundo entre tiros.
- Uma única arma especial pode ocupar o lugar da pistola como arma ativa. Pegar outra especial equipa a nova e deixa a anterior no chão.
- Cada granada de combate permite um arremesso. Granadas não se acumulam. Após o arremesso ou o esgotamento da metralhadora, a pistola volta a ser a arma ativa.
- A única metralhadora começa com 30 balas em dez rajadas de três, sem penalidade de movimento. Quando o portador morre, a arma cai com a munição restante. Se esgotada durante a sobrevivência, reaparece com outro terrorista após 15 s.
- As balas são visíveis e viajam com velocidade finita para permitir esquivas.

### Colisões (Q30–Q32)

- Os personagens atravessam uns aos outros sem bloquear a passagem.
- Uma bala desaparece ao atingir o primeiro personagem. Só superfícies sólidas provocam ricochete.
- A bala só pode atingir seu próprio atirador depois de ricochetear. A explosão de uma granada pode atingir quem a lançou.

### Coleta (Q33–Q34)

| Item | Regra |
|---|---|
| Cartão | Automática se o John ainda não tiver um |
| Tênis ou colete | Automática se o John estiver sem o item ou se o novo tiver maior durabilidade |
| Metralhadora ou granada de combate | Manual, com o comando para cima |

Coletar um cartão encerra imediatamente a proteção ao nascer, inclusive quando a coleta é automática.

## Rodada 4 — Física das armas e mira

### Ricochete e alcance (Q35–Q38)

- Cada bala de pistola ou metralhadora pode ricochetear uma vez. O ângulo de reflexão é igual ao de incidência. A pistola segue a direção indicada. A dispersão da metralhadora ocorre no disparo e a mesma regra de reflexão vale para cada bala.
- Chão, teto, paredes, portas fechadas de elevador e caixas metálicas refletem balas. Mesas e caixas de madeira absorvem o tiro. Acertar um personagem encerra o trajeto da bala.
- A unidade de referência é a largura visível do cenário. Uma bala percorre essa distância em 0,6 s. Seu alcance total é de 1,5 vez essa largura, somando os trechos antes e depois do ricochete.

### Mira (Q39–Q42)

- A mira é manual e acompanha o John sem reduzir sua velocidade de caminhada.
- A linha pontilhada da pistola mostra o trajeto previsto, incluindo o ricochete, até o limite do alcance ou da tela. A previsão considera a geometria do cenário e ignora personagens.
- A metralhadora exibe uma linha central pontilhada e um cone translúcido. Cada projétil sai com desvio aleatório de até 3° para cada lado.

### Granada de combate e explosões (Q43–Q47)

- A direção do joystick direito define o ângulo e seu deslocamento define a força. Perto do centro, soltar cancela. Fora dessa zona, o alcance varia de curto a longo. A linha pontilhada mostra a parábola prevista.
- O temporizador de dois segundos começa no arremesso. O jogador pode mirar sem limite de tempo.
- Em voo, a granada atravessa personagens e quica no cenário. Obstáculos sólidos bloqueiam o dano da explosão.
- No MVP, explosões afetam personagens e preservam o cenário. Os trechos de vidro são distribuídos no início da rodada.

## Rodada 5 — Inteligência artificial dos terroristas

### Patrulha e percepção (Q48–Q52)

- Cada terrorista permanece no andar em que nasceu. Não pula nem usa escadas, elevadores ou dutos. Patrulha horizontalmente a 60% da velocidade máxima do John, para por períodos aleatórios de 0,5 a 2 s e inverte o sentido diante de paredes ou obstáculos intransponíveis. Na perseguição, chega a 100% da velocidade máxima do John.
- Reconhece automaticamente Johns visíveis no mesmo andar dentro de um cone frontal de 90°, com alcance de 75% da largura visível do cenário. Paredes bloqueiam a visão e personagens não. O cone é invisível aos jogadores.
- Cada terrorista percebe o ambiente por conta própria. Disparos, explosões e elevadores no mesmo andar e dentro do alcance auditivo podem fazê-lo virar na direção do som. O ruído não informa quem atirou nem onde o atirador está agora. Não há alerta automático entre aliados.

### Combate e perseguição (Q53–Q57)

- Escolhe o John visível e vulnerável mais próximo, sem priorizar cartões ou armas. Mantém o alvo enquanto ele continuar visível e vulnerável.
- Antes do primeiro disparo, prepara a arma durante um intervalo aleatório de 0,4 a 0,8 s. Mira na posição atual do alvo, sem antecipar o movimento, com erro angular aleatório de até 6° para cada lado.
- Ao perder contato visual, segue até onde conseguir na direção da última posição conhecida, espera dois segundos e volta à patrulha.
- Evita disparar com um aliado diretamente na linha de tiro. Ricochetes, dispersão, explosões e deslocamentos após o disparo ainda podem ferir aliados.

### Equipamentos e cartões (Q58–Q61)

- No início da rodada, um terrorista recebe a única metralhadora. Entre os demais, a distribuição é de 20% com granada e 80% com pistola. O portador de arma especial passa a usar a pistola após o arremesso ou o fim da munição.
- Cada terrorista tem 25% de chance de nascer com colete novo. Ao morrer, deixa o colete com a durabilidade restante se ele ainda não tiver sido destruído.
- Os três cartões começam com terroristas de três andares diferentes. O portador inicial da metralhadora fica fora do sorteio dos cartões.
- Terroristas ignoram todos os itens no chão, inclusive cartões e armas. Usam apenas o equipamento recebido ao nascer.

## Rodada 6 — Prédio e movimentação

### Arquitetura (Q62–Q64)

Cada um dos cinco andares comuns mede quatro larguras de tela. A arquitetura é fixa no MVP. A cada rodada variam as posições iniciais dos personagens, a distribuição de equipamentos, os portadores dos cartões e os trechos de vidro.

Cada andar tem duas escadas próximas às extremidades, um elevador central e uma entrada de duto. As entradas de duto alternam de posição entre andares.

### Movimento e obstáculos (Q65–Q67)

- Em velocidade máxima, o John percorre uma largura de tela em 2 s e um andar livre em 8 s.
- O salto dura 0,6 s. No ponto mais alto, os pés ficam a 1,2 altura de personagem acima do chão. O alcance horizontal máximo é de 30% da largura da tela. É possível saltar parado e ajustar a direção no ar. A altura é fixa e não há salto duplo.
- Mesas e caixas podem separar áreas de patrulha. O desenho de cada andar deve dar espaço para os terroristas patrulharem, permitir que um John supere cada obstáculo comum com um salto e garantir acesso a todas as áreas e aos itens derrubados.

### Escadas (Q68–Q69)

O joystick esquerdo para cima ou para baixo controla a subida e a descida vertical. A passagem entre andares leva cerca de 1,5 s. O John fica visível e vulnerável, pode parar e disparar em 360°, mas não pode pular na escada.

### Elevadores (Q70–Q72)

- O comando de interação abre uma coluna temporária de andares. O jogador escolhe o destino por toque e continua vulnerável durante a escolha.
- As viagens são individuais e independentes. O elevador está sempre disponível em cada andar.
- A porta leva 0,5 s para fechar. A viagem leva 0,5 s por andar percorrido. Ao chegar, soa um aviso no destino. A porta começa a abrir 1 s depois.
- O John fica protegido apenas enquanto as portas estão completamente fechadas. A vulnerabilidade volta no início da abertura.

### Dutos e intervalo entre viagens (Q73–Q75)

Cada duto tem destino fixo e saída pelo teto no lado oposto do prédio.

| Andar de entrada | Andar de saída |
|---|---|
| 1 | 3 |
| 2 | 5 |
| 3 | 1 |
| 4 | 2 |
| 5 | 4 |

A entrada é instantânea. Durante a viagem de 1,5 s o John não pode atacar. Nos últimos 0,5 s a grade de destino balança e solta poeira. O John volta a ficar vulnerável ao começar a sair pelo teto.

Após sair de um elevador ou duto, o John precisa esperar 2 s antes de entrar em qualquer um desses dois transportes. As escadas permanecem disponíveis.

## Rodada 7 — Vidro, equipamentos e cartões

### Vidro e calçados (Q76–Q81)

- Cada andar comum recebe de dois a quatro trechos aleatórios de vidro, cada um com 10% a 20% da largura de tela. É preciso deixar espaço para preparar um salto. Não gerar vidro em pontos de nascimento, escadas, entradas ou saídas de elevadores e dutos, nem imediatamente antes ou depois de um obstáculo que exija salto.
- O primeiro contato com um trecho consome um ponto do tênis ou, se o John estiver descalço, um coração. Parar ou inverter a direção no mesmo trecho não repete o efeito. É preciso sair completamente e voltar a pisar nele para que haja nova cobrança.
- O último ponto do tênis protege até a saída do trecho, quando o tênis desaparece. Enquanto protegido, o John mantém a velocidade normal.
- Descalço, o John perde 30% da velocidade enquanto pisa no vidro. Após se ferir, deixa pegadas de sangue por cinco segundos. Cada pegada fica visível a todos por três segundos. Não há dano de sangramento e os terroristas não rastreiam pegadas.

### Equipamentos no chão (Q82–Q85)

- A rodada começa com todos os equipamentos em posse de personagens. Cada terrorista morto tem 20% de chance de deixar um tênis compatível.
- Tênis, coletes e granadas de combate desaparecem após 30 s no chão. Cartões e metralhadora permanecem até a coleta ou o fim da sobrevivência.
- Ao substituir automaticamente um tênis ou colete por outro melhor, o antigo desaparece.
- O comando para cima prioriza a coleta de arma especial, depois elevador ou duto e por último escada. Um ícone indica a próxima ação. Se uma troca deixar uma arma no mesmo local, o próximo comando prioriza o transporte.

### Informação e classificação (Q86–Q91)

- **Q86.** Sobre personagens visíveis, a seta azul marca quem carrega cartão, seja John ou terrorista. A vermelha identifica a metralhadora e a dourada, o John com maior tempo vivo. As setas podem coexistir.
- **Q87.** Não há indicação da localização de cartões fora do enquadramento. O HUD não informa andares, quantidades por andar, direção ou distância de cartões, estejam no chão ou com um portador.
- O John não pode descartar o cartão voluntariamente. Mantém a posse até morrer, sair definitivamente ou se classificar.
- Se dois Johns elegíveis disputarem o mesmo cartão, o servidor compara o instante em que cada um entrou na área de coleta. Em empate exato, decide por sorteio.
- Todo John vivo e conectado com cartão se classifica, mesmo em trânsito na escada, elevador ou duto.
- Só contam danos e coletas ocorridos antes de 4:00. No instante 4:00, a classificação tem prioridade. O estado congela, a posse dos cartões fica definida e projéteis e granadas em curso são descartados.

## Rodada 8 — Corrida final

### Percurso (Q92–Q94)

- O corredor mede 15 larguras de tela. A velocidade máxima permite percorrê-lo em 30 s sem parar. O limite de 50 s deixa 20 s de margem.
- A cada rodada, o jogo combina aleatoriamente segmentos previamente desenhados e testados. Todos os finalistas recebem a mesma sequência.
- Três setores de cinco larguras de tela apresentam dificuldade fácil, média e difícil. A frequência e as combinações de obstáculos mudam, mantendo a velocidade de movimento.

### Obstáculos (Q95–Q99)

- O MVP combina vidro, caixas e mesas, andaimes e plataformas, e disparos horizontais. Cada percurso inclui de seis a nove trechos de vidro, todos superáveis individualmente com um salto.
- **Q97-R e Q105.** Os atiradores da corrida são terroristas estacionários ativados por proximidade. Têm um ponto de vida, não usam colete e não deixam itens quando eliminados. Seus disparos horizontais são previsíveis, com aviso visual, na altura das pernas. Cada acerto causa um ponto de dano. Os tiros desses atiradores não ricocheteiam.
- Cada obstáculo dinâmico é ativado quando o finalista daquele corredor alcança uma posição predeterminada. A ativação independe do avanço dos demais.
- Todo percurso deve permitir uma passagem sem dano ambiental mesmo sem tênis nem colete. Essa garantia exclui as granadas dos espectadores.

### Movimento e apresentação (Q100–Q104)

- O John pode correr, parar ou recuar livremente. Não há corrida automática nem ajuste de velocidade conforme a colocação.
- Na visão dos finalistas, cada corredor tem câmera independente. A escala dos personagens é constante. Com três finalistas, o corredor local ocupa o centro. Com dois, ambos ficam centralizados e o local fica abaixo. Um corredor único fica no centro.
- **Q102 — opção B.** Uma única barra de progresso no HUD mostra a posição horizontal de todos os finalistas ao longo do percurso. Cada marcador tem a mesma cor que identifica seu corredor. Não há barras individuais. A barra serve apenas para acompanhar a corrida.
- O corredor de um finalista eliminado permanece no lugar, congelado e escurecido, com a indicação **ELIMINADO**.
- **Q104-R.** O elevador consome o cartão e o John recupera a vida. Conserva a pistola, a arma especial equipada com a munição restante e a durabilidade do tênis e do colete. Os dois joysticks e o botão de pulo permanecem nas posições da sobrevivência.

### Combate na corrida (Q106–Q108)

- Mirar e disparar não reduzem a velocidade. O jogador decide se usa o polegar direito para atirar ou pular.
- Cada corredor contém seus próprios terroristas, projéteis, ricochetes e explosões. Nenhum finalista pode atingir outro. A única interferência externa é a granada de espectador, replicada na mesma posição do percurso em cada corredor.
- As balas dos Johns continuam sujeitas a um ricochete e podem atingir o próprio atirador após a reflexão. A granada de combate também pode ferir quem a lançou.

## Rodada 9 — Granadas dos espectadores

- **Q109.** O espectador escolhe o ponto de queda diretamente na imagem de um corredor. A posição horizontal escolhida no percurso vale para todos os corredores.
- **Q109-R — opção B.** Na visão do espectador, todos os corredores mostram o mesmo trecho do percurso. A câmera acompanha o líder no centro horizontal e mostra 50% mais extensão horizontal que a câmera de um finalista. Quem ficar para trás pode sair do enquadramento. A barra compartilhada continua mostrando o progresso de todos.
- **Q110-R.** Tanto a granada de combate quanto a de espectador explodem dois segundos após o lançamento. O tempo aprendido durante a sobrevivência continua válido na final. Em velocidade máxima, o John percorre em 1,5 s a distância do centro à borda direita de um enquadramento fixo do espectador. Esse cálculo não prevê pausas ou desvios diante de obstáculos e inimigos.

### Lançamento e efeitos (Q111–Q115)

- O espectador toca no corredor, arrasta para ajustar o ponto de queda e solta para lançar. Pode cancelar arrastando para a área de cancelamento. Só quem está mirando vê a previsão.
- A explosão pode eliminar os atiradores estacionários. Eles permanecem mortos até o fim da rodada, inclusive em corredores cujos finalistas ainda não chegaram ao local.
- Ambas as granadas têm raio de 20% da largura de tela do finalista, independentemente do afastamento da câmera do espectador. Obstáculos sólidos bloqueiam a explosão.
- A explosão pode impulsionar o John para frente ou para trás em até 15% da largura de tela. Com proteção do colete, o deslocamento máximo cai pela metade.

### Restrições e placar (Q116–Q119)

- Os espectadores não podem lançar nos três primeiros segundos da corrida nem escolher um ponto de queda na última largura de tela antes da chegada.
- Cada espectador elegível recebe uma granada gratuita por final. Só pode haver um lançamento de espectador ativo por vez, replicado nos corredores, com intervalo global de dois segundos. Em caso de disputa, vale o primeiro lançamento válido. Os demais conservam a granada e veem o tempo até a próxima oportunidade. Não há fila automática.
- O placar final revela a autoria dos lançamentos. Granadas não utilizadas expiram ao fim da rodada.

### Dano das granadas (Q120 — opção B)

Esta decisão substitui o dano reduzido da Q23. Toda granada causa três pontos de dano no centro e um na periferia. O risco de eliminação recompensa quem preserva o colete e se esquiva durante a corrida.

Um John com três corações atingido no centro da explosão morre se estiver sem colete. Com um ponto de colete, sobrevive com um coração. Com o colete intacto, perde os três pontos de proteção e conserva os três corações.

## Rodada 10 — Identidade visual, revelações e placar

### Aparência e disfarce (Q121–Q125)

- Pixel art 2D com personagens expressivos, animações curtas e cenários detalhados em um prédio de escritórios dos anos 1980 à noite.
- O John usa regata branca e calça escura. Começa descalço, exibe tênis e colete quando equipados e aparenta mais ferimentos à medida que perde vida.
- Durante a sobrevivência, quatro aparências de terrorista são distribuídas aleatoriamente entre bots e Johns disfarçados, sem efeito nos atributos. Os disfarces sempre exibem calçados.
- Adversários veem a arma ativa, o colete e a seta azul do cartão. O calçado real, a vida e a durabilidade ficam ocultos.
- Os finalistas aparecem como Johns. Azul, laranja e verde distinguem os participantes nos detalhes da roupa, nos nomes e nos marcadores da barra compartilhada. Cada cor tem um símbolo próprio, consistente para todos.

### Revelações e objetivo (Q126–Q128)

- Durante a sobrevivência, um John morto revela sua aparência real por 1,5 s, sem apelido. Nomes e histórico de eliminações ficam ocultos até a classificação.
- Nos dez segundos de transição, a apresentação revela os apelidos dos finalistas, seus equipamentos, a durabilidade restante e a munição disponível.
- A chamada de largada destaca o resgate dos reféns no telhado. A contagem indica quando começa a corrida. A fuga com a mangueira acontece somente depois do resgate, na sequência automática de vitória.

### Estatísticas e destaques (Q129–Q132)

| Título | Critério |
|---|---|
| Sobrevivente | Vitória na corrida |
| Imortal | Maior tempo vivo consecutivo |
| Caçador | Mais terroristas eliminados |
| Traidor | Mais Johns eliminados |
| Inimigo de si mesmo | Mais mortes por dano próprio |
| Mão leve | Mais cartões coletados |
| Estraga-prazeres | Mais finalistas eliminados como espectador |

Registrar também o total de mortes, o tempo carregando cartão e a distância alcançada na corrida. Não conceder títulos por valores zerados.

O placar de cinco segundos apresenta o vencedor, quando houver, e até três destaques relevantes. As estatísticas completas da rodada anterior ficam disponíveis para consulta opcional durante a rodada seguinte. Apenas as vitórias se acumulam enquanto a pessoa permanece na sala. O total é descartado quando ela sai.

## Rodada 11 — Áudio, feedback de combate e interface

### Som e sinais visuais (Q133–Q136)

- Durante a sobrevivência, o jogador ouve o ambiente do prédio e os efeitos das ações. A trilha instrumental original começa na preparação para a corrida.
- O volume e a direção do áudio indicam a origem aproximada dos sons. Sons de outros andares chegam abafados. Isso descreve a experiência do jogador. A audição dos terroristas continua limitada ao próprio andar.
- A pistola tem som seco e curto, a metralhadora soa em rajadas e o ricochete produz um som metálico agudo. A granada produz sons ao quicar e explodir.
- O elevador toca uma campainha, o duto produz vibração metálica e o vidro estala sob os pés. As escadas são silenciosas. A coleta do cartão emite um sinal eletrônico. O tênis rasgando e o colete sendo destruído têm sons próprios de ruptura e impacto.
- Pequenas ondas animadas mostram a origem de disparos, explosões, elevadores e dutos quando ela está no enquadramento. Esses sinais também funcionam com o áudio desligado.
- Na corrida, cada finalista ouve somente os efeitos do próprio corredor. Para os espectadores, o áudio prioriza o corredor do líder.

### Combate e legibilidade (Q137–Q140)

- Um acerto produz um clarão breve, animação de impacto e som. O efeito metálico indica absorção pelo colete. Adversários não exibem barras de vida nem números de dano.
- Ao receber um tiro, o John vê a borda da tela piscar em vermelho na direção de origem do disparo. O HUD anima a perda de vida ou de durabilidade do colete.
- A violência em pixel art usa pequenas partículas vermelhas, pegadas de sangue e mortes rápidas, sem desmembramentos ou detalhes gráficos.
- Explosões provocam tremor breve e discreto, limitado à região ou ao corredor afetado. O jogador pode desativá-lo.

### HUD e configurações (Q141–Q143)

Durante a sobrevivência, o HUD superior mostra permanentemente vida, relógio, tênis, colete, arma ativa, munição, posse do cartão e andar atual. Tênis e colete indicam a durabilidade restante. A pistola exibe ∞. O indicador de cartão informa apenas a posse do próprio John.

| Tempo decorrido | Aviso |
|---|---|
| 3:00 | FALTA 1 MINUTO PARA A CLASSIFICAÇÃO |
| 3:30 | 30 SEGUNDOS! |
| 3:50 | Início da contagem regressiva destacada |
| 4:00 | SALVE OS REFÉNS! se houver finalistas. Caso contrário, a derrota começa imediatamente. |

O menu permite ligar ou desligar separadamente a música, os efeitos sonoros e o tremor de câmera, ajustar o tamanho dos controles, compartilhar a sala ou sair dela. Abrir o menu não pausa a partida online.

## Rodada 12 — Encerramento cinematográfico

### Vitória e resgate (Q144–Q148)

- O primeiro John a tocar a escada do telhado vence imediatamente. A simulação de todos os corredores congela e nenhuma explosão pendente pode alterar o resultado.
- Os corredores dão lugar a uma única vista vertical do telhado e da fachada. O vencedor conserva sua cor, seus ferimentos e o estado visível do colete e dos calçados.
- **Q146-R — resgate em 10 segundos.** Os reféns saem pela porta do telhado em direção ao heliporto enquanto um helicóptero se aproxima. O vencedor precisa fazer o grupo voltar para dentro e impedir o pouso antes da explosão. Na descrição do autor, tiros para o alto alertam os reféns e fazem o piloto se afastar. O helicóptero se retira com os reféns já a caminho do interior do prédio. Depois de colocar o grupo a salvo, o John usa a mangueira de incêndio para saltar pela fachada.
- A mensagem de vitória só aparece depois que o salto confirma a sobrevivência do John. Exibir “REFÉNS A SALVO!”, o apelido do vencedor e “SALVOU O DIA” antes do placar.

### Derrota coletiva (Q149–Q150)

Sem a intervenção de um vencedor, a explosão atinge o telhado, os reféns e o helicóptero. A sequência é a mesma nas três derrotas. A mensagem indica a causa.

| Causa | Mensagem |
|---|---|
| Nenhum classificado | NINGUÉM CHEGOU AO TELHADO |
| Todos os finalistas foram eliminados, inclusive por desconexão | NENHUM HERÓI SOBREVIVEU |
| Tempo esgotado | TARDE DEMAIS |

Sem classificados às 4:00, a derrota começa imediatamente, sem apresentação nem contagem regressiva.

### Transição entre rodadas (Q151–Q153)

Todos assistem à mesma sequência automática, sincronizada e sem opção de pular no MVP. Os controles desaparecem inclusive para espectadores com granada disponível. Após o placar, a rodada seguinte começa diretamente no prédio com dois segundos de proteção ao nascer, sem lobby, confirmação ou contagem regressiva.

## Rodada 13 — Navegador e dispositivos

### Acesso e enquadramento (Q154–Q158)

- O MVP roda diretamente no navegador de celulares e computadores, sem cadastro, instalação ou download manual. Uma versão instalável como PWA fica fora do MVP.
- O cenário mantém a proporção vertical e a mesma extensão visível entre dispositivos para quem exerce o mesmo papel. O espaço adicional é distribuído entre HUD, controles e margens. A câmera dos espectadores preserva o enquadramento ampliado definido na Q109-R.
- No desktop e no celular em orientação horizontal, a área de jogo fica centralizada com margens laterais. No celular, um aviso discreto sugere voltar à vertical sem interromper a partida.
- A tela cheia é opcional e tem botão próprio quando o navegador oferece suporte.

### Controles e salas compartilhadas (Q159–Q161)

| Ação no desktop | Comando |
|---|---|
| Andar | A ou D |
| Subir escada ou interagir | W |
| Descer escada | S |
| Pular | Espaço |
| Mirar e disparar | Segurar o botão esquerdo do mouse e soltar para disparar |
| Cancelar disparo | Botão direito do mouse |
| Escolher andar do elevador | Clicar no andar |
| Lançar granada de espectador | Clicar no corredor, arrastar e soltar |
| Abrir configurações | Esc |

Celulares e computadores compartilham salas. Pular e mirar simultaneamente é permitido em ambos. Avaliar nos testes a diferença de desempenho entre os controles.

### Foco, preferências e orientação inicial (Q162–Q164)

- Ao perder o foco, interromper o movimento e cancelar a mira sem disparar. O personagem continua vulnerável. Silenciar o áudio local enquanto a página estiver oculta. Se a conexão cair, aplicar as regras de desconexão da fase atual.
- Guardar localmente o último apelido, as opções de áudio, o tamanho dos controles e a preferência de tremor de câmera. Estatísticas competitivas não persistem após a sessão.
- A primeira partida começa sem tutorial obrigatório. Dicas contextuais explicam como andar, atirar, interagir, coletar um cartão e saltar sobre o vidro. Cada dica desaparece quando o jogador usa a respectiva mecânica.

## Rodada 14 — Arquitetura técnica multiplayer e hospedagem

O jogo deve abrir em um endereço gratuito do GitHub Pages (`github.io`). O orçamento de hospedagem é zero. O MVP exige multiplayer real entre pessoas. Todos os Johns são humanos, inclusive quando há apenas um na sala. Os terroristas continuam sendo controlados pelo jogo.

A entrada automática em salas públicas e os convites por link continuam no escopo. O cliente será publicado no GitHub Pages e o servidor autoritativo do MVP será hospedado no Render Free.

O [plano gratuito do Render](https://render.com/docs/free) pode suspender o serviço após 15 minutos sem tráfego de entrada. A reativação pode levar cerca de um minuto. As [mensagens WebSocket enviadas pelo servidor](https://render.com/docs/websocket) consomem a franquia de transferência. A experiência de entrada deve levar em conta a espera e a possível indisponibilidade por esgotamento de cota.

### Organização e autoridade (Q165–Q167)

- TypeScript no cliente e no servidor. PixiJS para renderização, Vite para o frontend, Node.js para o backend, WebSockets para comunicação e npm para dependências.
- Um único repositório reúne `client`, `server` e `shared`. O módulo compartilhado contém as regras comuns, a física, os tipos e as configurações.
- O cliente captura os comandos e cuida da apresentação e da previsão local. O servidor valida os comandos e determina o movimento, as colisões, os projéteis, as ações dos terroristas, o dano, as mortes, os itens, o relógio, a classificação, a vitória e as estatísticas.

### Simulação e rede (Q168–Q170)

| Parâmetro inicial | Frequência |
|---|---:|
| Simulação oficial | 60 Hz |
| Atualização do estado pela rede | 20 Hz |
| Envio periódico de controles | 30 Hz |

Validar as frequências em testes de carga. O cliente prevê o próprio movimento, reconcilia a previsão com as respostas do servidor e interpola o movimento dos demais personagens. O servidor processa disparos ao recebê-los, sem reconstrução histórica da partida no MVP.

### Execução e protocolo (Q171–Q174)

- Uma instância do Render Free na Virgínia, EUA, administra várias salas independentes. Validar latência a partir do Brasil e capacidade simultânea em testes.
- O estado de cada sala reside em memória. Não há banco de dados no MVP. Reiniciar a instância encerra as partidas em andamento.
- A comunicação usa WebSocket seguro com mensagens JSON tipadas e validadas.

### Desenvolvimento (Q175–Q177)

- Centralizar os parâmetros de balanceamento em arquivos de configuração.
- Restringir as ferramentas de diagnóstico ao ambiente de desenvolvimento. Elas abrangem colisões, cones de percepção, FPS, latência real e simulada, relógio, pontos de nascimento, início direto na corrida, geração de equipamentos e reinício da rodada.
- Usar representações gráficas provisórias e identificáveis durante a validação das mecânicas, antes da arte definitiva em pixel art.

### Conexão, publicação e custos (Q178–Q182)

- Solicitar conexão ao abrir a página, em paralelo à escolha do apelido. Enquanto aguarda a inicialização, mostrar “Preparando o prédio…” e “Conectando ao servidor”.
- Em caso de indisponibilidade, informar o jogador e oferecer nova tentativa. Não preencher vagas humanas com bots.
- Após aprovação dos testes na branch `main`, automatizar a publicação do frontend no GitHub Pages via GitHub Actions e a atualização do backend pela integração do Render.
- Manter o servidor portátil, com suporte a Docker e sem dependência de recursos exclusivos do Render.
- Não exigir planos pagos nem adicionar método de pagamento ao Render. Aceitar suspensão ao esgotar a franquia gratuita.

## Rodada 15 — Casos extremos

### Convites e inatividade (Q183–Q186)

- O limite de três minutos vale para seleção automática. Com vaga, o convidado pode disputar cartões até o fim da sobrevivência. A partir de 4:00, entra como espectador sem granada até a rodada seguinte.
- Se a sala estiver cheia, oferecer espera por uma vaga fora da partida ou entrada automática em outra sala. Se a sala tiver sido encerrada, informar o ocorrido e oferecer entrada automática em outra.
- Na sobrevivência, avisar após 60 s sem comandos e remover da sala após 90 s. Não contar tempo como espectador nem em sequências automáticas.

### Reconexão e eliminação (Q187–Q189)

- Se o John morrer desconectado, os itens caem na morte. O prazo de três segundos para renascer conta desde a morte, mas o retorno ao jogo exige reconexão dentro dos cinco segundos contados desde a queda da conexão.
- O prazo de reconexão de cinco segundos também vale na apresentação da final. Ao expirar, o finalista perde a vaga sem substituição. Assim que não restar nenhum finalista, ocorre derrota coletiva, mesmo antes da largada.
- Depois de uma desconexão definitiva, o retorno é uma nova entrada sujeita às regras da fase atual, sem recuperar itens, cartão ou estatísticas.

### População e quedas de itens (Q190–Q192)

- Recalcular a necessidade de reposição a cada mudança de população. Contar os humanos aguardando renascimento. Cancelar reposições pendentes que excederiam a meta de 20 personagens.
- Se a queda de um item o deixar inacessível, reposicioná-lo no ponto acessível mais próximo.
- Se o John desaparecer definitivamente em um elevador ou duto antes de chegar ao destino, deixar seus itens na entrada do transporte.

### Eventos simultâneos e fim da fase (Q193–Q196)

- Mortes simultâneas são válidas. Resolver as mortes antes das coletas. Personagens mortos não recolhem itens, mesmo quando estão sobre eles.
- Balas e granadas continuam ativas após a morte de quem disparou ou lançou. Creditar eliminações póstumas no placar.
- Um cartão no chão às 4:00 representa uma vaga vazia. Não redistribuir cartões.
- A classificação e a vitória prevalecem sobre a persistência dos projéteis. Ao alcançar a escada, o vencedor cancela inclusive explosões de espectadores previstas para o mesmo instante.

### Sala com um humano (Q197)

Um único John disputa os cartões contra 19 terroristas. Se conseguir a vaga e continuar sozinho, corre contra o relógio em um único corredor, sem granadas de espectadores.
