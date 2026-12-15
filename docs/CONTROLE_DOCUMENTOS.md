# Controle de Documentos — GS Work Order

Registro interno de numeração SHEQ e histórico de revisões dos documentos
gerados pelo sistema (PDFs e planilhas Excel). Não é exibido no app — serve
para consulta/apresentação (ex.: auditoria) quando solicitado.

A numeração e a versão exibidas em cada documento vêm de uma única fonte no
código: [`lib/pdf/doc-control.ts`](../lib/pdf/doc-control.ts).

## Regra

Sempre que o gerador de um destes documentos for alterado (layout, cálculo,
conteúdo), a versão sobe **+1** em `lib/pdf/doc-control.ts` **e** uma linha é
adicionada ao histórico abaixo, com data e resumo da mudança. Numeração SHEQ
(o número em si) só muda se o documento for formalmente reclassificado —
não sobe a cada atualização de conteúdo.

## Documentos e numeração atual

| Documento                       | SHEQ n° | Versão atual | Gerado em |
|----------------------------------|:-------:|:-------------:|-----------|
| RDO (Relatório Diário de Obra)    | 151     | V 02          | `lib/pdf/rdo.ts` |
| RDO simplificado (formato v2)     | 151     | V 03          | `lib/pdf/rdo-v2.ts` |
| RDO v3 (atividades, leituras HMI, checklist, SHEQ) | 151 | V 04 | `lib/pdf/rdo-v3.ts` |
| Ficha de Amostragem (PDF)         | 152     | V 00          | `app/projetos/[id]/fisico-quimicos/page.tsx` (`gerarPDFGeral`) |
| Excel de Amostragem               | 153     | V 00          | `app/projetos/[id]/fisico-quimicos/page.tsx` (`gerarExcelGeral`) |
| Ficha Descritiva de Solo          | 154     | V 05          | `lib/pdf/soil-profile.ts` |
| Mapa Geral do Site                | 155     | V 01          | `lib/pdf/mapa-geral.ts` |

(Work Orders mantém a numeração anterior, SHEQ n° 001 — fora do escopo desta
atualização.)

## Histórico de revisões

### 2026-07-23 — Adoção da numeração SHEQ 151–154
Atribuída a numeração SHEQ definitiva aos 4 documentos acima (antes: RDO=004,
Ficha/Excel de Amostragem=002 os dois, Ficha Descritiva de Solo=003). Criado
`lib/pdf/doc-control.ts` como fonte única do número + versão, usado por todos
os geradores. Não conta como revisão de conteúdo (reclassificação de
numeração) — versão mantida em V00 para os quatro.

Contexto: nos dias anteriores a Ficha Descritiva de Solo já havia recebido
melhorias visuais (texturas mais naturais nas camadas de solo, gráfico de
leitura de PID/VOC substituindo o valor solto, fusão visual de camadas
consecutivas do mesmo tipo) — mudanças de conteúdo reais, mas anteriores à
adoção deste controle formal de versão, por isso não numeradas
retroativamente.

### 2026-07-23 — RDO: cabeçalho redesenhado (V00 → V01)
Cabeçalho do PDF do RDO modernizado: hierarquia tipográfica clara (rótulo
"Relatório Diário de Obra" pequeno, nome do projeto em destaque como título
principal — antes as 3 linhas tinham o mesmo peso visual), faixa de destaque
verde na lateral esquerda, e selo (badge) contornado para o número SHEQ/versão
no lugar da linha de texto solta. Fonte do nome do projeto encolhe
automaticamente se for muito longo, sem sobrepor a logo. Nenhuma mudança de
conteúdo/dados, só de layout do cabeçalho.

### 2026-08-05 — RDO: renomeia coluna "Empresa Parceira" para "Empresa" (V01 → V02)
Cabeçalho da tabela "Mão de Obra e Efetivo" — só o rótulo da coluna mudou,
sem alteração de dados/cálculo.

### 2026-08-28 — Ficha Descritiva de Solo: corrige leitura ausente e rótulos colados na margem do gráfico de PID/VOC (V00 → V01)
Duas correções no gráfico de leitura de PID/VOC do perfil:

1. Desde a separação do lançamento de leituras de PID/VOC da descrição de
   camada (`mergeLayersWithVocReadings`), o gráfico só conseguia plotar uma
   leitura quando sua profundidade coincidia com o INÍCIO de algum intervalo
   entre camadas. A última leitura de uma sondagem (feita exatamente na
   profundidade total) nunca é início de intervalo nenhum, então sempre
   ficava de fora do gráfico, mesmo aparecendo corretamente na lista de
   leituras da tela de lançamento. O gráfico agora plota cada leitura na sua
   profundidade real (quando lançada no fluxo novo, separado por leitura) em
   vez de depender do ponto médio da camada mesclada.
2. O rótulo numérico ao lado de cada ponto ficava colado/cortado na linha de
   fronteira da camada sempre que a leitura caía bem naquela profundidade
   (comum, já que as leituras são feitas em profundidades fixas). O texto
   agora sobe um pouco em relação ao marcador, sem alterar a posição real do
   ponto.

Registros antigos (sem leituras separadas) continuam exatamente como antes
em ambos os casos.

### 2026-09-01 — Mapa Geral do Site: novo documento (V00)
Primeira versão (Fase 1 do desafio de mapas/plumas/seções): mostra todos os
poços de um projeto (a partir dos Perfis Descritivos) posicionados sobre
imagem de satélite gratuita, com legenda, seta norte, escala e o mesmo
cabeçalho de marca dos demais documentos. Poços sem coordenada válida (não
preenchida, ou com latitude/longitude gravada por engano no campo de UTM —
resquício do fluxo antigo de captura por GPS) não são plotados; ficam
listados como pendência na própria tela, com atalho pra corrigir usando o
seletor de mapa. Ainda não inclui plumas de contaminação (Fase 2) nem
seções de solo (fora de escopo por ora).

### 2026-09-08 — Ficha Descritiva de Solo: adiciona indicação de Fase Livre (V01 → V02)
Novo campo "Fase Livre" (Sim/Não) lançado na seção "Dados da Sondagem" do
app (mobile e desktop), passando a aparecer também no cabeçalho do PDF, em
destaque (vermelho) quando encontrada. Sem alteração no restante do
layout/conteúdo.

### 2026-09-09 — Mapa Geral do Site: marcação por tipo de poço + legenda por grupo (V00 → V01)
Os pontos passam a ser coloridos pelo prefixo alfabético do nome do poço
(ex.: todos os "SD-xx" numa cor, todos os "PM-xx" noutra) em vez de um único
marcador preto uniforme — mesma lógica usada na tela (mapa ao vivo, com
legenda flutuante no canto do mapa) e no PDF exportado, cuja legenda lateral
passou a listar cada tipo com sua cor e contagem, no lugar do bloco genérico
"Poço / Perfil Descritivo" anterior. Cores atribuídas em ordem alfabética dos
tipos presentes a partir de uma paleta categórica fixa (mesma ordem sempre,
nunca sorteada); a partir do 9° tipo distinto num mesmo projeto, os
excedentes caem num cinza neutro ("Outros") em vez de inventar mais cores.

### 2026-11-09 — RDO simplificado: novo layout (formato v2, V02 → V03)
Novo formato de RDO (`formato = 'v2'`), gerado por `lib/pdf/rdo-v2.ts`. Sai do
documento: condições climáticas, mão de obra/efetivo, assinaturas e o card de
status de segurança. Entram: atividades fixas do projeto (Realizado Sim/Não),
tabela de leituras de instrumentos por grupo com leitura anterior e
volume/consumo do dia (acumulado: leitura − anterior; estoque: anterior −
atual, com reabastecimento identificado; "não coletado" fica em branco, não
vira zero), atividades do dia com responsáveis e status concluído/não
concluído, e ocorrências em campo único. RDOs antigos (`formato = 'v1'`)
continuam sendo gerados pelo layout V02, sem alteração.

### 2026-12-03 — Ficha Descritiva de Solo: redesenho visual (V02 → V03)
Mudança só de apresentação, sem alteração de dados, textura, fatiamento ou
gráfico de PID. Tipografia da marca (Red Hat Text, servida de
`public/fonts`) no lugar de Helvetica; margens laterais de 18 para 30 px;
cabeçalho refeito (logo, título em caixa normal e identificação do poço em
destaque, sem barra roxa e sem tabela de células encaixotadas); metadados em
dois níveis (método, profundidade, NA, seção filtrante e fase livre em
destaque; data, elaborador, cota, coordenadas, zona e diâmetros como apoio)
sobre fundo pastel; linhas da tabela em cinza quente de 0,5 px no lugar de
bordas escuras de 1,5 px; nomes dos tipos de solo em caixa normal (antes caixa
alta); legenda sem cartões e rodapé com filete fino em cinza.

### 2026-12-03 — Ficha Descritiva de Solo: metadados em bloco técnico e "Elaborado por" real (mantém V03)
Ajuste dentro da mesma revisão V03 (ainda não distribuída com o layout anterior
em uso): os metadados deixam o cartão rosado com rótulos espaçados e viram três
colunas de chave/valor com filetes finos. O campo "Elaborado por" passa a
mostrar o nome de quem criou o perfil (coluna `elaborado_por`, gravada na
criação pelo app); perfis anteriores, sem esse dado, seguem mostrando
"GreenSoil do Brasil".

### 2026-12-09 — RDO v3: atividades, pendências, leituras com HMI, checklist e SHEQ (V03 → V04)
Novo formato de RDO (`formato = 'v3'`), gerado por `lib/pdf/rdo-v3.ts`. Seções: resumo
da visita (contagens e destaques por regra, sem IA), SHEQ (acesso, vazamentos,
instrumentos/equipamentos quebrados, WPI e LRMA), atividades fixas / pontuais / não
previstas, pendências (novas, resolvidas na visita e em aberto), leituras agrupadas com
valor de campo, valor no HMI, leitura anterior e volume/consumo do dia (incluindo volume
reposto em tanques), checklist de equipamentos e instrumentos por estado (Sim / Não /
N/A), coletas do dia, observações, registro fotográfico das atividades (até 3 por
atividade) e foto opcional da unidade. RDOs v1 e v2 mantêm seus layouts.

### 2026-12-14 — Ficha Descritiva de Solo: variante "somente descrição litológica" (V03 → V04)
Nova opção de geração (`somenteLitologia`) com o mesmo layout, mas sem as
informações de instalação do poço: saem o desenho construtivo (tubo, seção
filtrante, pré-filtro/bentonita, cabeçote), os diâmetros de instalação/sondagem
e a seção filtrante. Ficam solo (camadas, legenda, leitura de PID), data,
nível d'água (linha azul na coluna do perfil), profundidade total, método,
elaborador, cota, coordenadas e fase livre. Cabeçalho passa a "Descrição
litológica", coluna "Perfil Geológico" e rodapé "Descrição Litológica". Mesmo
número SHEQ (154); a versão V04 vale para as duas variantes. Disponível no
botão "PDF só litologia" do perfil e na opção "Somente descrição litológica" da
seleção em lote da lista de Perfis Descritivos do projeto.

### 2026-12-15 — Ficha Descritiva de Solo: perfil de ponto sub-slab (V04 → V05)
Novo tipo de perfil (`tipo_registro = 'subslab'`, migração 0025) para pontos de
amostragem de vapores sob a laje com Vapor Pin, gerado por `buildSubslabHTML` em
`lib/pdf/soil-profile.ts`. Mesmo cabeçalho, bloco de metadados e rodapé da ficha
de solo; profundidades em centímetros. O desenho mostra o piso e o aterro (com a
textura de cada material), o furo de cada broca com largura proporcional ao
diâmetro (ex.: Ø 38 mm na laje e Ø 16 mm no aterro), o Vapor Pin com a tampa de
proteção e o pré-filtro de areia no furo de menor diâmetro, com rótulos de
profundidade e diâmetro à direita. Um mesmo perfil pode listar vários pontos com a
mesma construção (ex.: SS-01, SS-02, SS-03). Mesmo número SHEQ (154); a versão
V05 vale para as duas variantes (poço e sub-slab).
