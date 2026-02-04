use std::collections::HashMap;
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use tokio::sync::RwLock;
use tracing::{debug, info, warn};
use zenoh::prelude::r#async::*;

use crate::proto::device::DeviceInfo;
use crate::proto::sidecar::ZenohConfig;

/// Zenoh 桥接统计信息
pub struct ZenohStats {
    pub uptime_seconds: i64,
    pub messages_sent: i64,
    pub messages_received: i64,
    pub active_subscriptions: Vec<String>,
}

/// Zenoh 桥接器
/// 
/// 封装 Zenoh 会话，提供发布/订阅/查询等操作
#[derive(Clone)]
pub struct ZenohBridge {
    session: Arc<Session>,
    session_id: String,
    start_time: Instant,
    messages_sent: Arc<AtomicI64>,
    messages_received: Arc<AtomicI64>,
    subscriptions: Arc<RwLock<HashMap<String, Subscriber<'static, ()>>>>,
    discovery_running: Arc<RwLock<bool>>,
}

impl ZenohBridge {
    /// 创建新的 Zenoh 桥接器
    pub async fn new(config: ZenohConfig) -> Result<Self> {
        let mut zenoh_config = zenoh::config::Config::default();
        
        // 设置模式
        match config.mode() {
            crate::proto::sidecar::ZenohMode::Peer => {
                zenoh_config.set_mode(Some(WhatAmI::Peer)).unwrap();
            }
            crate::proto::sidecar::ZenohMode::Client => {
                zenoh_config.set_mode(Some(WhatAmI::Client)).unwrap();
            }
            crate::proto::sidecar::ZenohMode::Router => {
                zenoh_config.set_mode(Some(WhatAmI::Router)).unwrap();
            }
        }
        
        // 设置连接端点
        if !config.connect_endpoints.is_empty() {
            zenoh_config.connect.endpoints = config.connect_endpoints
                .iter()
                .filter_map(|e| e.parse().ok())
                .collect();
        }
        
        // 设置监听端点
        if !config.listen_endpoints.is_empty() {
            zenoh_config.listen.endpoints = config.listen_endpoints
                .iter()
                .filter_map(|e| e.parse().ok())
                .collect();
        }
        
        // 打开会话
        let session = zenoh::open(zenoh_config)
            .res()
            .await
            .map_err(|e| anyhow!("Failed to open Zenoh session: {}", e))?;
        
        let session_id = session.zid().to_string();
        
        info!("Zenoh session opened: {}", session_id);
        
        Ok(Self {
            session: Arc::new(session),
            session_id,
            start_time: Instant::now(),
            messages_sent: Arc::new(AtomicI64::new(0)),
            messages_received: Arc::new(AtomicI64::new(0)),
            subscriptions: Arc::new(RwLock::new(HashMap::new())),
            discovery_running: Arc::new(RwLock::new(false)),
        })
    }
    
    /// 获取会话 ID
    pub fn session_id(&self) -> &str {
        &self.session_id
    }
    
    /// 获取统计信息
    pub async fn get_stats(&self) -> ZenohStats {
        let subscriptions = self.subscriptions.read().await;
        
        ZenohStats {
            uptime_seconds: self.start_time.elapsed().as_secs() as i64,
            messages_sent: self.messages_sent.load(Ordering::Relaxed),
            messages_received: self.messages_received.load(Ordering::Relaxed),
            active_subscriptions: subscriptions.keys().cloned().collect(),
        }
    }
    
    /// 发布消息
    pub async fn publish(&self, topic: &str, payload: &[u8]) -> Result<()> {
        self.session
            .put(topic, payload.to_vec())
            .res()
            .await
            .map_err(|e| anyhow!("Failed to publish: {}", e))?;
        
        self.messages_sent.fetch_add(1, Ordering::Relaxed);
        debug!("Published to {}: {} bytes", topic, payload.len());
        
        Ok(())
    }
    
    /// 订阅主题
    pub async fn subscribe<F>(&self, topic_pattern: &str, callback: F) -> Result<()>
    where
        F: Fn(String, Vec<u8>, i64) + Send + Sync + 'static,
    {
        let subscriber = self.session
            .declare_subscriber(topic_pattern)
            .res()
            .await
            .map_err(|e| anyhow!("Failed to subscribe: {}", e))?;
        
        let messages_received = self.messages_received.clone();
        let topic_pattern_owned = topic_pattern.to_string();
        
        // Spawn task to handle incoming samples
        let sub_clone = subscriber.clone();
        tokio::spawn(async move {
            while let Ok(sample) = sub_clone.recv_async().await {
                messages_received.fetch_add(1, Ordering::Relaxed);
                
                let topic = sample.key_expr.to_string();
                let payload = sample.value.payload.contiguous().to_vec();
                let timestamp = sample.timestamp
                    .map(|t| t.get_time().as_u64() as i64 / 1_000_000)  // Convert to ms
                    .unwrap_or_else(|| chrono::Utc::now().timestamp_millis());
                
                callback(topic, payload, timestamp);
            }
        });
        
        // Store subscriber
        self.subscriptions.write().await.insert(topic_pattern_owned, subscriber);
        
        Ok(())
    }
    
    /// 取消订阅
    pub async fn unsubscribe(&self, subscription_id: &str) {
        self.subscriptions.write().await.remove(subscription_id);
    }
    
    /// 查询
    pub async fn query(
        &self,
        topic: &str,
        payload: Option<&[u8]>,
        timeout_ms: i64,
    ) -> Result<Vec<(String, Vec<u8>)>> {
        let timeout = Duration::from_millis(timeout_ms.max(1000) as u64);
        
        let mut builder = self.session.get(topic).timeout(timeout);
        
        if let Some(p) = payload {
            builder = builder.with_value(p.to_vec());
        }
        
        let replies = builder
            .res()
            .await
            .map_err(|e| anyhow!("Failed to query: {}", e))?;
        
        let mut results = Vec::new();
        
        while let Ok(reply) = replies.recv_async().await {
            match reply.sample {
                Ok(sample) => {
                    let topic = sample.key_expr.to_string();
                    let payload = sample.value.payload.contiguous().to_vec();
                    results.push((topic, payload));
                }
                Err(e) => {
                    warn!("Query reply error: {}", e);
                }
            }
        }
        
        Ok(results)
    }
    
    /// 开始设备发现
    pub async fn start_discovery<F>(&self, callback: F, timeout_ms: i64)
    where
        F: Fn(DeviceInfo) + Send + Sync + 'static,
    {
        *self.discovery_running.write().await = true;
        
        // Subscribe to device announcements
        let discovery_topic = "device/+/announce";
        
        if let Err(e) = self.subscribe(discovery_topic, move |topic, payload, _timestamp| {
            // Parse device info from payload
            if let Ok(device_info) = prost::Message::decode(payload.as_slice()) {
                callback(device_info);
            }
        }).await {
            warn!("Failed to start discovery subscription: {}", e);
            return;
        }
        
        info!("Device discovery started");
        
        // Run discovery for specified timeout
        if timeout_ms > 0 {
            let discovery_running = self.discovery_running.clone();
            let timeout = Duration::from_millis(timeout_ms as u64);
            
            tokio::spawn(async move {
                tokio::time::sleep(timeout).await;
                *discovery_running.write().await = false;
            });
        }
    }
    
    /// 停止设备发现
    pub async fn stop_discovery(&self) {
        *self.discovery_running.write().await = false;
        self.unsubscribe("device/+/announce").await;
        info!("Device discovery stopped");
    }
    
    /// 关闭会话
    pub async fn close(self) {
        info!("Closing Zenoh session: {}", self.session_id);
        // Session will be closed when dropped
    }
}
