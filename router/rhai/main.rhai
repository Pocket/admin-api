import "forward_claims" as forward_claims;
import "capture_context" as capture_context;

// Runs after the authorization plugin, which rejects requests without a JWT
// with a 401 first. Running validate any earlier would turn those into 500s.
fn supergraph_service(service) {
    service.map_request(|request| {
        forward_claims::validate(request);
        capture_context::process_request(request);
    });
}

fn subgraph_service(service, subgraph) {
    service.map_request(|request| forward_claims::process_request(request));
}
