# Eletiva Gil

**Português** · [English](README.en.md)

Sistema de inscrição em eletivas escolares. O aluno entra com matrícula e data de nascimento, consulta as opções do seu ano e escolhe uma eletiva. A administração organiza turmas e vagas, define períodos de inscrição e acompanha os relatórios. O painel recebe atualizações de vagas via Socket.IO.

## Executar no computador

Use Node.js 22, pnpm 10.4.1 e um banco PostgreSQL de desenvolvimento. Copie `.env.example` para `.env`, informe a conexão em `DATABASE_URL` e gere um valor exclusivo para `JWT_SECRET`. A configuração Manus só é necessária para o fluxo de login via OAuth.

```sh
pnpm install --frozen-lockfile
pnpm exec drizzle-kit migrate
pnpm dev
```

Abra `http://localhost:3000` ou a porta exibida no terminal. As migrações criam a estrutura do banco. Para testar a inscrição, cadastre turmas, eletivas e identidades fictícias em um banco separado. Para abrir o painel, entre com a matrícula de uma pessoa marcada com `isAdmin` na tabela `students` ou use uma conta Manus com a função `admin`. Não há senha separada para o painel.

## Regras de inscrição

- A administração escolhe, na aba Salas, quais salas participam e, em cada eletiva, quais podem escolhê-la.
- O aluno vê as eletivas abertas para a sala dele e escolhe uma.
- Inscrição e cancelamento só funcionam com o período aberto. Depois disso, a mudança é feita pela administração.
- Eletivas desativadas somem para os alunos e continuam no painel para reativação.
- O limite de vagas não pode ficar abaixo do número de inscritos.
- Tudo pertence a um ano letivo. O painel abre o próximo e mostra os anteriores só para consulta, com a turma que o aluno tinha na época.
- Após oito tentativas erradas, a matrícula espera até quinze minutos para entrar.

## Verificar

```sh
pnpm check
pnpm test
pnpm build
pnpm start
```

`docker-compose.yml` prepara a aplicação e o Nginx. O banco fica fora dele, por exemplo no Neon: informe a conexão em `DATABASE_URL` e um `JWT_SECRET` próprio no `.env`, ajuste o domínio em `nginx.conf` e providencie os certificados para o proxy TLS. As migrações rodam sozinhas antes de a aplicação iniciar. Fora do Compose, use `pnpm build && pnpm db:migrate`. A implantação ainda precisa dos dados iniciais do ambiente.

### Integração com PostgreSQL descartável

Em um terminal Bash com Docker, Node.js 22 e pnpm 10.4.1, execute na raiz após instalar as dependências. Use somente um banco local vazio. Se a porta 5432 estiver ocupada, libere outra porta e ajuste a URL antes de continuar.

```bash
(
  set -e
  id=$(docker run -d --rm -p 127.0.0.1:5432:5432 -e POSTGRES_DB=app_test -e POSTGRES_USER=runner -e POSTGRES_PASSWORD=local_test postgres:18)
  trap 'docker stop "$id"' EXIT
  for i in {1..60}; do
    if docker exec "$id" pg_isready -h 127.0.0.1 -U runner -d app_test; then break; fi
    sleep 2
  done
  export DATABASE_URL="postgresql://runner:local_test@127.0.0.1:5432/app_test"
  pnpm exec drizzle-kit migrate
  pnpm test:integration
)
```

A integração cria uma turma e dois alunos fictícios para disputar uma vaga. Uma inscrição deve ser confirmada e a outra recusada. Após o cancelamento, o segundo aluno consegue se inscrever. Os testes também viram o ano letivo e montam um banco vazio com a migração.

## Trazer os dados do MySQL antigo

As versões anteriores usavam MySQL. Para mudar, pare o site antigo, guarde uma cópia dele e rode, com o PostgreSQL ainda vazio:

```sh
pnpm db:migrate
MYSQL_URL="mysql://..." DATABASE_URL="postgresql://..." pnpm db:copiar-mysql
```

O comando só lê o MySQL, copia tudo junto ou nada e mostra a contagem de cada tabela. As pessoas precisam entrar de novo no site. Para os testes também conferirem a cópia, informe um MySQL descartável em `MYSQL_TESTE_URL`.

## Importar alunos

Na aba Alunos, "Importar planilha" aceita `.xls` e `.xlsx`, com uma turma por aba e as colunas Matrícula, Nome e Data de nascimento. O arquivo é lido no navegador, e só essas colunas vão para o servidor.

Antes de gravar, o painel mostra quem é novo, quem muda e onde há erro. A matrícula identifica o aluno: repetir a planilha não duplica ninguém. Quem falta na planilha continua cadastrado. Nascimento diferente do cadastrado só muda se você marcar o aluno. Inscrições e acesso ao painel não mudam.

## Virar o ano letivo

1. Espere as inscrições terminarem ou desative o período. O painel não abre o ano novo com inscrições abertas.
2. No painel, clique em "Abrir" ao lado do ano letivo e confirme.
3. Exporte os relatórios que a escola quer guardar e faça uma cópia do banco.
4. Na aba Salas, clique em "Passar alunos de ano". O 1º ano vai para o 2º, o 2º vai para o 3º e os alunos do 3º são apagados.
5. Na aba Alunos, importe a planilha dos alunos novos do 1º ano. Depois cadastre as eletivas e os períodos.

Abrir o ano não apaga nada. Passar os alunos de ano apaga quem estava no 3º, com todas as inscrições, inclusive nos relatórios anteriores. Quem administra o painel não é apagado. A passagem vale uma vez por ano letivo, só antes das primeiras inscrições, e não há como desfazer pelo painel.

[Trello público](https://trello.com/b/1nQOP7H4)
