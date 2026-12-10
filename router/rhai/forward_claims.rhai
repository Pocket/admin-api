// Forwards the validated JWT claims to the subgraphs as headers. The router
// has already rejected missing and invalid JWTs by the time this runs.

// Join a JSON array into the comma-separated string that Headers.set produced
// from an array in the Node gateway.
fn join(values) {
    values.reduce(|joined, v| if joined == () { v.to_string() } else { joined + `,${v}` })
}

// Rejects the client request, as the Node gateway did, when the JWT has no
// identity to take the username from.
fn validate(request) {
    let identities = request.context[Router.APOLLO_AUTHENTICATION_JWT_CLAIMS]["identities"];
    if identities == () || identities.is_empty() {
        throw #{ status: 500, message: "Internal server error" };
    }
}

fn process_request(request) {
    let claims = request.context[Router.APOLLO_AUTHENTICATION_JWT_CLAIMS];

    let headers = request.headers;

    // The raw token, without the "Bearer " prefix.
    request.subgraph.headers["jwt"] = headers["authorization"].split(" ")[1];
    request.subgraph.headers["name"] = claims["name"];
    request.subgraph.headers["groups"] = join(json::decode(claims["custom:groups"]));
    request.subgraph.headers["username"] = claims["identities"][0]["userId"];

    // Subgraphs run their own CSRF prevention and need this on multipart
    // requests.
    if headers.contains("apollo-require-preflight") {
        request.subgraph.headers["apollo-require-preflight"] =
            headers["apollo-require-preflight"];
    }

    // The originating client is the leftmost address.
    if headers.contains("x-forwarded-for") {
        let ip = headers["x-forwarded-for"].split(",")[0];
        ip.trim(); // Rhai's trim edits in place and returns nothing.
        request.subgraph.headers["origin-client-ip"] = ip;
    }
}
