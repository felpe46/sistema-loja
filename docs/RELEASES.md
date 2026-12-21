# Lançamentos

O número publicado segue `MAJOR.MINOR.PATCH`: correções compatíveis aumentam PATCH (`1.0.1`), novas funções compatíveis aumentam MINOR (`1.1.0`) e mudanças incompatíveis aumentam MAJOR (`2.0.0`). A versão deve ser igual em `package.json`, `package-lock.json`, `CHANGELOG.md` e na tag Git `vX.Y.Z`.

## Preparar uma versão

1. Trabalhe em uma ramificação e registre as mudanças em **Não lançado** no `CHANGELOG.md`.
2. Revise alterações de banco e compatibilidade com pedidos antigos. Mantenha dados e chaves fora do Git.
3. Execute `npm run lint`, `npm test` e a verificação de tipos. Faça o build em uma cópia separada da pasta usada pela produção: o servidor entrega os arquivos de `dist` diretamente, portanto compilar ali pode atualizar a interface antes do reinício da API.
4. Escolha o próximo número, atualize `package.json` e `package-lock.json`, mova as notas para a seção datada da versão e crie um commit de lançamento.
5. Crie uma tag anotada `vX.Y.Z` nesse commit. A tag identifica exatamente o código da versão; não aponte a tag para um commit anterior às alterações implantadas.

## Publicar e conferir

1. Faça uma cópia consistente do banco de produção e de `security.key` antes de qualquer migração.
2. Publique o build e o código da mesma tag em uma janela controlada, depois reinicie a tarefa `ComandaLoja`.
3. Confirme que o site e a API respondem, que pedidos e relatórios existentes continuam acessíveis e que a versão no navegador foi atualizada. Abas abertas antes da publicação podem precisar ser recarregadas.
4. Registre qual tag está rodando e preserve a cópia anterior para recuperação. Uma reversão de código após migração de banco exige verificar a compatibilidade do esquema antes de reiniciar a versão antiga.

O lançamento inicial é `v1.0.0`. O banco de produção e os arquivos de configuração não fazem parte da tag.
