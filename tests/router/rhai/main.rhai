// Keep in sync with router/rhai/main.rhai; only router_service is test-only.
import "forward_claims" as forward_claims;
import "capture_context" as capture_context;

// Stands in for the JWT plugin, which needs a GraphOS license even locally.
// Tests send the claims as JSON in a header.
fn router_service(service) {
    service.map_request(|request| {
        if request.headers.contains("x-test-claims") {
            request.context[Router.APOLLO_AUTHENTICATION_JWT_CLAIMS] =
                parse_json(request.headers["x-test-claims"]);
        }
    });
}

fn supergraph_service(service) {
    service.map_request(|request| {
        forward_claims::validate(request);
        capture_context::process_request(request);
    });
}

fn subgraph_service(service, subgraph) {
    service.map_request(|request| forward_claims::process_request(request));
}
