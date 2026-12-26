# Tarefas em Markdown local

- Ao publicar, crie `.scratch/<funcionalidade>/` se necessário.
- Salve a especificação em `spec.md` e cada tarefa em `issues/NN-<slug>.md`, com numeração a partir de `01`.
- Para consultar uma tarefa, abra o caminho indicado ou localize o número na pasta da funcionalidade.
- Registre `Status:` no início do arquivo conforme `triage-labels.md`. Acrescente comentários ao final em `## Comments`.

## Wayfinder

Para `/wayfinder`, use `map.md` na pasta da iniciativa com as seções Notes, Decisions-so-far e Fog. Cada tarefa em `issues/` contém a pergunta e o campo `Type:` com `research`, `prototype`, `grilling` ou `task`.

Registre dependências no início em `Blocked by: NN, NN`. Escolha a primeira tarefa em ordem numérica que esteja aberta, sem responsável e com todas as dependências resolvidas.

Salve `Status: claimed` antes de começar. Ao concluir, acrescente a resposta em `## Answer`, marque `Status: resolved` e registre um resumo com link em Decisions-so-far.
