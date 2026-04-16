// build.rs — required by napi-build to emit linker instructions
// for the .node shared-library format Node.js expects.
extern crate napi_build;

fn main() {
    napi_build::setup();
}
