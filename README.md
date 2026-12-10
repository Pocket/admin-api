# Admin API

The Admin API is a federated (read: combined) graph dedicated to powering internal Pocket tools - meaning any applications that are internal to pocket and not client/user facing. These applications may include admin tools, machine learning/data processes, and analytics processes.

As of March 2022, the Admin API federates the following:

- All of [Prospect API](https://github.com/Pocket/prospect-api), as there are no public endpoints.
- The admin graph of [Curated Corpus API](https://github.com/Pocket/curated-corpus-api).
- The admin graph of [Collection API](https://github.com/Pocket/collection-api/).

Due to continued dependence on our Parser service, the Admin API also federates the `parser-graphql-wrapper`. (Yes, `parser-graphql-wrapper` is a part of both our public Client API and this private Admin API. Neat!)

## <a name="starting"></a> Starting the service

Note - after starting the service, you will still need to configure JWT authentication prior to being able to execute any operations through Apollo Sandbox. JWT authentication is covered in the next section.

### Initial setup - Running against dev subgraphs

- Install [rover cli](https://www.apollographql.com/docs/rover/getting-started) if not already configured.
- Copy `./local-supergraph-config.sample.yaml` to `./local-supergraph-config.yaml` if you haven't already. By default this will connect you to the dev subgraphs.
- Connect to Pocket VPN Dev
- Compose the supergraph: `rover supergraph compose --config ./local-supergraph-config.yaml --elv2-license accept > local-supergraph.graphql`
- Start the coprocessor, which the router calls whenever a response has GraphQL errors and fails the request if it is unreachable: `(cd coprocessor && npm ci && node index.js) &`. Without `SENTRY_DSN`, Sentry reporting is a no-op.
- Start the router with a GraphOS key for the dev graph: `APOLLO_GRAPH_REF=pocket-admin-api@development`, with the key in SSM at `/AdminAPI/Dev/APOLLO_KEY`. On macOS, Docker Desktop needs host networking enabled (Settings > Resources > Network, 4.34 or later). JWT authentication and the coprocessor are licensed features, so the router refuses to start without one: `docker run --rm --network host -e APOLLO_KEY -e APOLLO_GRAPH_REF -v "$PWD/router/router.yaml:/config/router.yaml:ro" -v "$PWD/router/jwks:/config/jwks:ro" -v "$PWD/router/rhai:/rhai:ro" -v "$PWD/local-supergraph.graphql:/sg.graphql:ro" $(grep -o 'ghcr.io/apollographql/router[^ ]*' Dockerfile) --config /config/router.yaml --supergraph /sg.graphql --hot-reload --dev`

The router serves the graph on http://localhost:4027/.

### Running against local subgraphs

Eventually, you'll likely want to test against at least one local subgraph. To do so, get the subgraph(s) in question running locally (this is different for each subgraph - check those READMEs for more info). Once the subgraph is running locally, update `./local-supergraph-config.yaml` to point to the local URL of the subgraph(s) in question - local endpoints should already exist in comments in `./local-supergraph-config.sample.yaml`. (It's fine to have a mix of dev and local subgraph endpoints.) Re-compose the supergraph and the router reloads it.

If you are using _only_ local subgraphs, you do not need to be connected to Pocket VPN Dev.

### Running against prod subgraphs

It's not recommended to use production subgraphs, but if you have to, you can change the subgraph endpoints in `./local-supergraph-config.yaml` to point to production. You'll need to be on Pocket VPN Prod, and cannot use a mix of dev and prod subgraph endpoints.

## How it works

admin-api is an [Apollo Router](https://www.apollographql.com/docs/graphos/routing) container. `router/router.yaml` configures it and fetches the supergraph from GraphOS using `APOLLO_KEY` and `APOLLO_GRAPH_REF`. The router validates the JWT, and `router/rhai/` forwards its claims to the subgraphs as headers (`jwt`, `name`, `groups`, `username`, `origin-client-ip`).

`coprocessor/` is a small Node service that runs in the same container and reports GraphQL errors to Sentry, because the router has no Sentry integration.

File uploads use the router's [preview file upload feature](https://www.apollographql.com/docs/graphos/routing/operations/file-upload). Check its release notes when upgrading the router.

## Testing

`node --test coprocessor/*.test.js tests/router/*.test.js` runs the coprocessor tests and starts the router in Docker against a stub subgraph. These tests cannot cover JWT token validation (invalid, expired and unknown-key tokens) or the coprocessor wiring: both need a GraphOS license, so the tests replace token validation with a Rhai script that reads claims from a header. Test those against the dev deployment.

## Authentication

All requests to the gateway require a valid JWT provided by our Cognito authentication service. You must pass this JWT as a header.

### Retrieving your JWT

To retrieve your current JWT:

1. Access the curation tools dev site: https://curation-admin-tools.getpocket.dev/
2. Complete the SSO login flow if asked
3. Once you are able to select a tool (e.g. Collections, Curated Corpus), open up the browser dev tools (cmd+option+i) and select the "Storage" tab
4. Expand Local Storage and find the entry for https://curation-admin-tools.getpocket.dev/
5. Select the `auth` key and find the `id_token` value - this is the JWT you need

### Passing your JWT as a header

Once you've retrieved your JWT, open up Apollo Sandbox for this service at http://localhost:4027/. In the **Headers** tab below the operation editor, add an `authorization` header with the value `Bearer YourVeryLongJWTGoesHere`.

You should now be able to execute operations with the permissions granted to your Cognito user via Mozillian Groups. For more information on these groups, see our [Shared Data document](https://getpocket.atlassian.net/wiki/spaces/PE/pages/2584150049/Pocket+Shared+Data#Authentication-%26-Authorization).

## Admin API Schema/Naming Conventions

The general principles guiding these are:

- What are GraphQl's own recommendations (Looking at http://spec.graphql.org/)
- What are the industry standards or standards used by the tools we use (Such as Apollo's recommendations: https://www.apollographql.com/docs/apollo-server/schema/schema/#naming-conventions)
- What will have the best compatibility with naming conventions in languages that our primary consumers of the API (apps) will use, to reduce likelihood of them having to rename or adapt them.

### Casing

Use `PascalCase` for:

- Definition names. Such as the names of types, enums, scalars, unions etc. (except directives, see below)

Use `camelCase` for:

- Field names
- Argument names
- Query and Mutation names
- Directive names

Use `ALL_CAPS` for:

- Enum options

### Acronyms & Abbreviations

For words like URL, HTTP, HTML, etc, do not uppercase all letters, just follow casing rules above.

Some examples:

For types:

- URL would be `Url`
- HTML would be `Html`
- ArticleHTML would be `ArticleHtml`

For fields:

- URL would be `url`
- articleURL would be `articleUrl`
- itemID would be `itemId`

For enums however, everything is already capitalized:

- URL would be `URL`
- articleURL would be `ARTICLE_URL`
