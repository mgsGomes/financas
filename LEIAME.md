# Minhas Finanças — app pessoal (celular + computador)

App de controle financeiro no estilo do Mobills. Funciona como PWA: o mesmo app roda no celular e no PC,
guarda os dados **localmente em cada aparelho** (IndexedDB) e sincroniza pela nuvem quando há internet.
Com o PC desligado ou sem internet, o app continua funcionando normalmente; ao reconectar, ele sincroniza sozinho.

## O que tem
Contas e cartões · receitas, despesas e transferências · pago/pendente · parcelas/repetição mensal ·
categorias editáveis · orçamento por categoria · gráfico por categoria · busca e filtros · tema claro/escuro ·
backup em JSON.

## Novidades da versão 5
Compras no cartão: sem "pago/pendente" por compra; cada parcela cai na fatura certa pelo fechamento; as pendências mostram só a fatura
(com o vencimento); nova tela da fatura (toque no cartão) com compras, pagamentos e botão Pagar; opção de informar o valor total e
dividir pelas parcelas. Não é preciso rodar o SQL de novo.

## Novidades da versão 4
Visual novo: tema escuro premium com azul (padrão; claro e automático em Mais → Aparência), ícones de linha, menu flutuante,
gráficos com gradiente e animações suaves. Novo ícone do app. Não é preciso rodar o SQL de novo.

## Novidades da versão 3
Bloqueio por PIN numérico (Mais → Segurança) com biometria opcional por aparelho · seletor de ícones em grade nas categorias ·
opção "Contar compras do cartão no mês da fatura" (Mais → Preferências). Não é preciso rodar o SQL de novo.

## Novidades da versão 2
Cartão com bandeira, fechamento e vencimento (fatura aberta e botão Pagar) · lançamentos pendentes que não mexem no saldo ·
saldo previsto do mês · gráficos (mês a mês, mês, ano) com filtro por categoria · cards da tela inicial personalizáveis
(Mais → Personalizar cards) · ponto de milhar ao digitar · repetir (diário a anual) e despesa fixa · alertas de contas dentro do app ·
"Incluir no saldo da tela inicial" por conta · objetivos, favoritas e frequência de gastos.
Para atualizar: envie os arquivos novos ao GitHub (Add file → Upload files). Não é preciso rodar o SQL de novo.

## Instalação (uma vez, ~10 min, tudo grátis)

### 1) Banco na nuvem (Supabase)
1. Crie uma conta em supabase.com e um projeto novo.
2. SQL Editor → New query → cole o conteúdo de `supabase.sql` → Run.
3. Authentication → Providers → Email: para uso pessoal, desative "Confirm email" (assim você cria a conta direto no app).
4. Project Settings → API: copie a **Project URL** e a chave **anon public**.

### 2) Colocar o app no ar (precisa de HTTPS para instalar no celular)
Qualquer hospedagem estática gratuita serve: Cloudflare Pages, Netlify (arrastar a pasta) ou GitHub Pages.
Envie todos os arquivos desta pasta, exceto `supabase.sql` e este LEIAME, se preferir.

### 3) Usar
1. Abra o endereço no celular (Chrome/Android: menu → Instalar app; iPhone/Safari: Compartilhar → Tela de Início).
2. No PC, abra o mesmo endereço no Chrome/Edge e clique no ícone de instalar na barra de endereço.
3. Em **Mais → Sincronização**, em cada aparelho: cole a URL e a chave anon, use o mesmo e-mail e senha
   (primeiro aparelho: "Criar conta"; os outros: "Entrar").

## Como a sincronização funciona
- Cada registro tem data de edição; se o mesmo item for alterado nos dois aparelhos, vale a edição mais recente.
- Exclusões também sincronizam. Sincroniza ao abrir, ao voltar para o app, ao reconectar, 2 s após cada alteração e a cada minuto.
- A chave anon é pública por desenho; quem protege seus dados é a regra de segurança por usuário (RLS) do `supabase.sql`.
- Faça backup de vez em quando em Mais → Exportar JSON.

## Teste rápido só no PC (sem nuvem)
Dentro da pasta: `python3 -m http.server 8000` e abra http://localhost:8000

## Versão 6
- Faturas são nomeadas pelo mês do vencimento (ex.: fecha 26/11, vence 07/12 = "Fatura de Dezembro").
- Ao abrir um cartão, a tela mostra a fatura mais urgente (fechada e não paga); lista com todas as faturas.
- Cartão de crédito não entra mais no "Saldo atual". O dinheiro só sai ao pagar a fatura. A "Previsto no fim do mês" desconta as faturas que vencem até o fim do mês.
- Setas ‹ › do card azul da fatura trocam de fatura; botões "Voltar" e "Editar cartão" separados.
- Tocar em "Receitas do mês" ou "Despesas do mês" na tela inicial abre a lista com filtros.

## Versão 7
- Lista de despesas do mês: compras do cartão aparecem como um registro por fatura (total, situação); tocar abre a fatura com todas as compras.

## Versão 8
- Lista de despesas: a fatura aparece no mês em que vence, com o total da fatura inteira.
