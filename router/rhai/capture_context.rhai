// Saves what the Sentry coprocessor reports with an error. The coprocessor's
// response stage never sees the request, so it reads these from the context.
fn process_request(request) {
    request.context["admin_api::query"] = request.body.query;
    request.context["admin_api::variables"] = request.body.variables.to_json();
    if request.headers.contains("x-amzn-trace-id") {
        request.context["admin_api::trace_id"] = request.headers["x-amzn-trace-id"];
    }
}
