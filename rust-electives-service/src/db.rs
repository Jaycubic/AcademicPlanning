use sqlx::{
    mysql::{MySqlConnectOptions, MySqlPoolOptions},
    postgres::PgPoolOptions,
    MySqlPool, PgPool,
};
use std::time::Duration;

use crate::config::Config;

pub async fn create_postgres_pool(config: &Config) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(config.db_pool_max)
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(60))
        .connect(&config.postgres_url)
        .await?;
    sqlx::query("SELECT 1").execute(&pool).await?;
    Ok(pool)
}

pub async fn create_identity_pool(config: &Config) -> anyhow::Result<MySqlPool> {
    let mut options = MySqlConnectOptions::new()
        .host(&config.mysql_host)
        .port(config.mysql_port)
        .database(&config.mysql_database)
        .username(&config.mysql_user);
    if !config.mysql_password.trim().is_empty() {
        options = options.password(&config.mysql_password);
    }
    let pool = MySqlPoolOptions::new()
        .max_connections(config.mysql_pool_max)
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(60))
        .connect_with(options)
        .await?;
    sqlx::query("SELECT 1").execute(&pool).await?;
    Ok(pool)
}

pub async fn validate_identity_schema(pool: &MySqlPool) -> anyhow::Result<()> {
    let rows = sqlx::query(
        "SELECT COLUMN_NAME, DATA_TYPE
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'studentdata'
           AND COLUMN_NAME IN ('Student Cvue No.', 'Email ID')",
    )
    .fetch_all(pool)
    .await?;
    if rows.len() != 2 {
        anyhow::bail!(
            "MySQL studentdata must expose Student Cvue No. and Email ID columns"
        );
    }

    for row in rows {
        use sqlx::Row;
        let name: String = row.try_get("COLUMN_NAME")?;
        let data_type: String = row.try_get("DATA_TYPE")?;
        let dt = data_type.to_ascii_lowercase();
        if name == "Student Cvue No." {
            if !matches!(
                dt.as_str(),
                "char" | "varchar" | "tinytext" | "text" | "mediumtext" | "longtext"
                    | "int" | "integer" | "bigint" | "mediumint" | "smallint" | "tinyint" | "decimal" | "numeric"
            ) {
                anyhow::bail!(
                    "MySQL studentdata.{name} has unsupported type '{data_type}'"
                );
            }
        } else if !matches!(
            dt.as_str(),
            "char" | "varchar" | "tinytext" | "text" | "mediumtext" | "longtext"
        ) {
            anyhow::bail!(
                "MySQL studentdata.{name} must be a character column to preserve identity values"
            );
        }
    }
    Ok(())
}
