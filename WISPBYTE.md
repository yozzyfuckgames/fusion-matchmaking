# Instalação na Wispbyte

1. Envie e extraia todo o conteúdo deste ZIP na aplicação Node.js.
2. Use Node.js 20 ou mais recente.
3. Comando de instalação: `npm ci --omit=dev`
4. Comando de inicialização: `npm start`
5. Configure as variáveis do `.env.example` no painel da hospedagem.

Para as provas automáticas do Fusion Anti-Cheat, edite somente o arquivo
`data/config_anticheat.json` e preencha `webhookUrl` com o webhook de um canal
administrativo privado. Essa configuração não pode ser alterada pelo Discord.
`includeAccusations` controla alertas de suspeita/detecção e `includeBans`
controla os registros de ban. Deixe ambos como `true` para receber bhop,
aimbot e outros detectores, além do motivo, duração e resultado de cada ban.
Os campos `confidenceWindowMinutes`, `caseWindowMinutes` e
`spamCooldownSeconds` controlam confiança, agrupamento dos casos e antispam.
`watchdogFailureThreshold` define quantas falhas seguidas geram alerta.
O monitor roda dentro do próprio processo do bot e
consulta todos os servidores por RCON; não é necessária outra VPS.

Use `/anticheat caso`, `/anticheat revisar` e `/anticheat metricas` para
investigar, concluir e medir os casos. Toda revisão fica registrada e também é
publicada no webhook administrativo.

Nunca envie o arquivo `.env` real em um ZIP público. O plugin SourceMod não fica
na aplicação Node.js: instale `matchmaking_csgo.smx` no servidor de jogo em
`csgo/addons/sourcemod/plugins/`.

## Vários servidores de partida

O servidor principal continua usando as variáveis `CSGO_SERVER_HOST`,
`CSGO_SERVER_PORT`, `CSGO_RCON_PASSWORD`, `CSGO_PUBLIC_ADDRESS` e
`CSGO_DEFAULT_SERVER_PASSWORD`. Depois que o bot estiver ligado, use os comandos
administrativos do Discord para administrar os demais servidores:

- `/adicionarservidor`: cadastra IP, porta, RCON, endereço público e senha padrão.
- `/editarservidor`: altera um servidor adicional.
- `/removerservidor`: remove um servidor que esteja livre.
- `/listarservidores`: mostra LIVRE, OCUPADO, OFFLINE ou MANUTENÇÃO.
- `/manutencaoservidor`: impede que novas partidas usem o servidor.
- `/testarservidor id:<id>`: testa o RCON e o plugin; sem ID testa o principal.
- `/liberarservidor`: remove manualmente uma reserva travada.
- `/tiposervidor id:primary tipo:Normal`: marca o principal como Normal.
- `/tiposervidor id:<id> tipo:FPS`: marca o servidor otimizado como FPS.
- `/status`: mostra publicamente filas, servidores livres e partidas em andamento.
- `/alertafila`: configura os avisos de ocupação da fila.
- `/watchdog`: configura recuperação e cancelamento de partidas travadas.
- `/relatorios`: consulta denúncias, provas, punições e recursos.

Instale a mesma versão de `matchmaking_csgo.smx` em todos os servidores. O bot
reserva automaticamente um servidor livre para cada partida e o libera ao fim
ou cancelamento. Se todos estiverem ocupados, a partida aguarda e tenta de novo
automaticamente.

Depois da escolha MD1/MD3/MD5 e antes dos capitães, os jogadores votam entre
**Servidor Normal** e **Servidor FPS**. O bot reserva somente um servidor livre
do tipo vencedor.

Os mapas também possuem pools independentes. Ao cadastrar use
`/addmap ... tipo:Normal`, `tipo:FPS` ou `tipo:Ambos`. Para mapas que já existem,
use `/tipomapa`; mapas antigos sem tipo são tratados como `NORMAL`. O veto mostra
somente mapas do tipo de servidor escolhido, mais os mapas marcados como `AMBOS`.
