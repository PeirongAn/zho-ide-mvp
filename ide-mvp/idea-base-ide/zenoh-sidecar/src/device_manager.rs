use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{anyhow, Result};
use tokio::sync::RwLock;
use tracing::{debug, info};

use crate::proto::device::{DeviceInfo, DeviceStatus, DeviceType};

/// 设备管理器实现
pub struct DeviceManagerImpl {
    devices: RwLock<HashMap<String, DeviceInfo>>,
    status_callbacks: RwLock<Vec<Arc<dyn Fn(String, DeviceStatus, String) + Send + Sync>>>,
    telemetry_callbacks: RwLock<HashMap<String, Vec<Arc<dyn Fn(String, String, Vec<u8>, i64) + Send + Sync>>>>,
}

impl DeviceManagerImpl {
    pub fn new() -> Self {
        Self {
            devices: RwLock::new(HashMap::new()),
            status_callbacks: RwLock::new(Vec::new()),
            telemetry_callbacks: RwLock::new(HashMap::new()),
        }
    }
    
    /// 注册设备
    pub fn register_device(&self, device: DeviceInfo) {
        let device_id = device.device_id.clone();
        
        tokio::spawn({
            let devices = self.devices.clone();
            async move {
                devices.write().await.insert(device_id.clone(), device);
                info!("Device registered: {}", device_id);
            }
        });
    }
    
    /// 注销设备
    pub async fn unregister_device(&self, device_id: &str) -> Option<DeviceInfo> {
        let removed = self.devices.write().await.remove(device_id);
        if removed.is_some() {
            info!("Device unregistered: {}", device_id);
        }
        removed
    }
    
    /// 列出设备
    pub fn list_devices(&self, type_filter: Option<&str>) -> Vec<DeviceInfo> {
        let devices = futures::executor::block_on(self.devices.read());
        
        devices.values()
            .filter(|d| {
                if let Some(filter) = type_filter {
                    if filter.is_empty() {
                        return true;
                    }
                    // Parse filter as DeviceType
                    let filter_type: DeviceType = filter.parse()
                        .unwrap_or(DeviceType::Unknown);
                    d.device_type() == filter_type
                } else {
                    true
                }
            })
            .cloned()
            .collect()
    }
    
    /// 获取设备
    pub fn get_device(&self, device_id: &str) -> Option<DeviceInfo> {
        let devices = futures::executor::block_on(self.devices.read());
        devices.get(device_id).cloned()
    }
    
    /// 更新设备状态
    pub async fn update_status(&self, device_id: &str, status: DeviceStatus, message: String) {
        // Update device
        if let Some(device) = self.devices.write().await.get_mut(device_id) {
            device.status = status as i32;
        }
        
        // Notify callbacks
        let callbacks = self.status_callbacks.read().await;
        for callback in callbacks.iter() {
            callback(device_id.to_string(), status, message.clone());
        }
    }
    
    /// 发送命令到设备
    pub async fn send_command(
        &self,
        device_id: &str,
        command_payload: &[u8],
        timeout_ms: i64,
    ) -> Result<Vec<u8>> {
        // Check if device exists
        let devices = self.devices.read().await;
        if !devices.contains_key(device_id) {
            return Err(anyhow!("Device not found: {}", device_id));
        }
        
        // TODO: Send command via Zenoh
        // This would be integrated with ZenohBridge
        
        debug!("Sending command to device {}: {} bytes", device_id, command_payload.len());
        
        // For now, return empty success
        Ok(vec![])
    }
    
    /// 订阅设备状态变化
    pub fn subscribe_status<F>(&self, device_ids: Vec<String>, callback: F)
    where
        F: Fn(String, DeviceStatus, String) + Send + Sync + 'static,
    {
        let callback = Arc::new(callback);
        
        tokio::spawn({
            let status_callbacks = self.status_callbacks.clone();
            async move {
                status_callbacks.write().await.push(callback);
            }
        });
    }
    
    /// 订阅遥测数据
    pub fn subscribe_telemetry<F>(
        &self,
        device_id: &str,
        telemetry_type: &str,
        max_rate_hz: i32,
        callback: F,
    ) where
        F: Fn(String, String, Vec<u8>, i64) + Send + Sync + 'static,
    {
        let device_id = device_id.to_string();
        let telemetry_type = telemetry_type.to_string();
        let callback = Arc::new(callback);
        
        tokio::spawn({
            let telemetry_callbacks = self.telemetry_callbacks.clone();
            async move {
                let key = format!("{}:{}", device_id, telemetry_type);
                telemetry_callbacks.write().await
                    .entry(key)
                    .or_insert_with(Vec::new)
                    .push(callback);
            }
        });
    }
    
    /// 处理遥测数据
    pub async fn handle_telemetry(
        &self,
        device_id: &str,
        telemetry_type: &str,
        payload: Vec<u8>,
        timestamp_us: i64,
    ) {
        let key = format!("{}:{}", device_id, telemetry_type);
        
        let callbacks = self.telemetry_callbacks.read().await;
        if let Some(cbs) = callbacks.get(&key) {
            for callback in cbs {
                callback(
                    device_id.to_string(),
                    telemetry_type.to_string(),
                    payload.clone(),
                    timestamp_us,
                );
            }
        }
    }
}

impl Default for DeviceManagerImpl {
    fn default() -> Self {
        Self::new()
    }
}
