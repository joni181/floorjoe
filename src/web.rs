use std::io;
use std::path::PathBuf;

use axum::Router;
use tower_http::services::{ServeDir, ServeFile};

pub fn with_frontend(api: Router) -> io::Result<Router> {
    let configured = std::env::var_os("FLOORJOE_WEB_DIR");
    let directory = configured
        .as_ref()
        .map_or_else(|| PathBuf::from("web/dist"), PathBuf::from);
    let entry = directory.join("index.html");
    if !entry.is_file() {
        if configured.is_none() {
            return Ok(api);
        }
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("Frontend entry point {} is missing", entry.display()),
        ));
    }

    let index = ServeFile::new(entry);
    Ok(api
        .route_service("/", index.clone())
        .route_service("/player", index.clone())
        .route_service("/player/", index.clone())
        .route_service("/pile", index.clone())
        .route_service("/pile/", index)
        .fallback_service(ServeDir::new(directory)))
}
