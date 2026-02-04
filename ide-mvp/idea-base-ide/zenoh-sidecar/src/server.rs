use std::net::SocketAddr;
use std::sync::Arc;

use tokio::sync::RwLock;
use tonic::{transport::Server, Request, Response, Status};
use tracing::{info, error};

use crate::proto::sidecar::{
    zenoh_sidecar_server::{ZenohSidecar, ZenohSidecarServer},
    device_manager_server::{DeviceManager, DeviceManagerServer},
    *,
};
use crate::proto::device::DeviceInfo;
use crate::zenoh_bridge::ZenohBridge;
use crate::device_manager::DeviceManagerImpl;

/// Zenoh Sidecar gRPC 服务实现
pub struct ZenohSidecarService {
    bridge: Arc<RwLock<Option<ZenohBridge>>>,
    device_manager: Arc<DeviceManagerImpl>,
}

impl ZenohSidecarService {
    pub fn new(device_manager: Arc<DeviceManagerImpl>) -> Self {
        Self {
            bridge: Arc::new(RwLock::new(None)),
            device_manager,
        }
    }
}

#[tonic::async_trait]
impl ZenohSidecar for ZenohSidecarService {
    async fn connect(
        &self,
        request: Request<ConnectRequest>,
    ) -> Result<Response<ConnectResponse>, Status> {
        let config = request.into_inner().config.unwrap_or_default();
        
        info!("Connecting to Zenoh with mode: {:?}", config.mode());
        
        match ZenohBridge::new(config).await {
            Ok(bridge) => {
                let session_id = bridge.session_id().to_string();
                *self.bridge.write().await = Some(bridge);
                
                info!("Connected to Zenoh, session: {}", session_id);
                
                Ok(Response::new(ConnectResponse {
                    success: true,
                    session_id,
                    error_message: String::new(),
                }))
            }
            Err(e) => {
                error!("Failed to connect to Zenoh: {}", e);
                Ok(Response::new(ConnectResponse {
                    success: false,
                    session_id: String::new(),
                    error_message: e.to_string(),
                }))
            }
        }
    }

    async fn disconnect(
        &self,
        _request: Request<DisconnectRequest>,
    ) -> Result<Response<DisconnectResponse>, Status> {
        if let Some(bridge) = self.bridge.write().await.take() {
            bridge.close().await;
            info!("Disconnected from Zenoh");
        }
        
        Ok(Response::new(DisconnectResponse { success: true }))
    }

    async fn get_status(
        &self,
        _request: Request<StatusRequest>,
    ) -> Result<Response<StatusResponse>, Status> {
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            let stats = b.get_stats().await;
            Ok(Response::new(StatusResponse {
                connected: true,
                session_id: b.session_id().to_string(),
                uptime_seconds: stats.uptime_seconds,
                messages_sent: stats.messages_sent,
                messages_received: stats.messages_received,
                active_subscriptions: stats.active_subscriptions,
            }))
        } else {
            Ok(Response::new(StatusResponse {
                connected: false,
                session_id: String::new(),
                uptime_seconds: 0,
                messages_sent: 0,
                messages_received: 0,
                active_subscriptions: vec![],
            }))
        }
    }

    async fn publish(
        &self,
        request: Request<PublishRequest>,
    ) -> Result<Response<PublishResponse>, Status> {
        let req = request.into_inner();
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            match b.publish(&req.topic, &req.payload).await {
                Ok(_) => Ok(Response::new(PublishResponse {
                    success: true,
                    error_message: String::new(),
                })),
                Err(e) => Ok(Response::new(PublishResponse {
                    success: false,
                    error_message: e.to_string(),
                })),
            }
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }

    type SubscribeStream = tokio_stream::wrappers::ReceiverStream<Result<SubscribeEvent, Status>>;

    async fn subscribe(
        &self,
        request: Request<SubscribeRequest>,
    ) -> Result<Response<Self::SubscribeStream>, Status> {
        let req = request.into_inner();
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            let (tx, rx) = tokio::sync::mpsc::channel(100);
            let subscription_id = req.subscription_id.clone();
            
            b.subscribe(&req.topic_pattern, move |topic, payload, timestamp| {
                let event = SubscribeEvent {
                    subscription_id: subscription_id.clone(),
                    topic,
                    payload,
                    timestamp_ms: timestamp,
                    encoding: Encoding::Raw as i32,
                };
                let _ = tx.blocking_send(Ok(event));
            }).await.map_err(|e| Status::internal(e.to_string()))?;
            
            Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }

    async fn unsubscribe(
        &self,
        request: Request<UnsubscribeRequest>,
    ) -> Result<Response<UnsubscribeResponse>, Status> {
        let req = request.into_inner();
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            b.unsubscribe(&req.subscription_id).await;
            Ok(Response::new(UnsubscribeResponse { success: true }))
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }

    async fn query(
        &self,
        request: Request<QueryRequest>,
    ) -> Result<Response<QueryResponse>, Status> {
        let req = request.into_inner();
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            match b.query(&req.topic, req.payload.as_ref(), req.timeout_ms).await {
                Ok(replies) => Ok(Response::new(QueryResponse {
                    success: true,
                    replies: replies.into_iter().map(|(topic, payload)| QueryReply {
                        topic,
                        payload,
                    }).collect(),
                    error_message: String::new(),
                })),
                Err(e) => Ok(Response::new(QueryResponse {
                    success: false,
                    replies: vec![],
                    error_message: e.to_string(),
                })),
            }
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }

    type DeclareQueryableStream = tokio_stream::wrappers::ReceiverStream<Result<QueryableEvent, Status>>;

    async fn declare_queryable(
        &self,
        request: Request<DeclareQueryableRequest>,
    ) -> Result<Response<Self::DeclareQueryableStream>, Status> {
        let req = request.into_inner();
        let (tx, rx) = tokio::sync::mpsc::channel(100);
        
        // TODO: Implement queryable declaration
        let _ = (req, tx);
        
        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
    }

    type StartDiscoveryStream = tokio_stream::wrappers::ReceiverStream<Result<DiscoveryEvent, Status>>;

    async fn start_discovery(
        &self,
        request: Request<StartDiscoveryRequest>,
    ) -> Result<Response<Self::StartDiscoveryStream>, Status> {
        let req = request.into_inner();
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            let (tx, rx) = tokio::sync::mpsc::channel(100);
            let device_manager = self.device_manager.clone();
            
            // Start discovery in background
            let bridge_clone = b.clone();
            tokio::spawn(async move {
                bridge_clone.start_discovery(move |device_info| {
                    // Register device
                    device_manager.register_device(device_info.clone());
                    
                    let event = DiscoveryEvent {
                        event: Some(crate::proto::sidecar::discovery_event::Event::DeviceFound(device_info)),
                    };
                    let _ = tx.blocking_send(Ok(event));
                }, req.timeout_ms).await;
            });
            
            Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }

    async fn stop_discovery(
        &self,
        _request: Request<StopDiscoveryRequest>,
    ) -> Result<Response<StopDiscoveryResponse>, Status> {
        let bridge = self.bridge.read().await;
        
        if let Some(ref b) = *bridge {
            b.stop_discovery().await;
            Ok(Response::new(StopDiscoveryResponse { success: true }))
        } else {
            Err(Status::failed_precondition("Not connected to Zenoh"))
        }
    }
}

/// Device Manager gRPC 服务实现
pub struct DeviceManagerService {
    manager: Arc<DeviceManagerImpl>,
}

impl DeviceManagerService {
    pub fn new(manager: Arc<DeviceManagerImpl>) -> Self {
        Self { manager }
    }
}

#[tonic::async_trait]
impl DeviceManager for DeviceManagerService {
    async fn list_devices(
        &self,
        request: Request<ListDevicesRequest>,
    ) -> Result<Response<ListDevicesResponse>, Status> {
        let req = request.into_inner();
        let devices = self.manager.list_devices(req.device_type_filter.as_deref());
        
        Ok(Response::new(ListDevicesResponse { devices }))
    }

    async fn get_device(
        &self,
        request: Request<GetDeviceRequest>,
    ) -> Result<Response<DeviceInfo>, Status> {
        let req = request.into_inner();
        
        self.manager.get_device(&req.device_id)
            .map(Response::new)
            .ok_or_else(|| Status::not_found("Device not found"))
    }

    async fn send_command(
        &self,
        request: Request<SendCommandRequest>,
    ) -> Result<Response<SendCommandResponse>, Status> {
        let req = request.into_inner();
        
        match self.manager.send_command(&req.device_id, &req.command_payload, req.timeout_ms).await {
            Ok(result) => Ok(Response::new(SendCommandResponse {
                success: true,
                result_payload: result,
                error_message: String::new(),
            })),
            Err(e) => Ok(Response::new(SendCommandResponse {
                success: false,
                result_payload: vec![],
                error_message: e.to_string(),
            })),
        }
    }

    type SubscribeDeviceStatusStream = tokio_stream::wrappers::ReceiverStream<Result<DeviceStatusEvent, Status>>;

    async fn subscribe_device_status(
        &self,
        request: Request<SubscribeDeviceStatusRequest>,
    ) -> Result<Response<Self::SubscribeDeviceStatusStream>, Status> {
        let req = request.into_inner();
        let (tx, rx) = tokio::sync::mpsc::channel(100);
        
        self.manager.subscribe_status(req.device_ids, move |device_id, status, message| {
            let event = DeviceStatusEvent {
                device_id,
                status: status as i32,
                timestamp_ms: chrono::Utc::now().timestamp_millis(),
                message,
            };
            let _ = tx.blocking_send(Ok(event));
        });
        
        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
    }

    type SubscribeTelemetryStream = tokio_stream::wrappers::ReceiverStream<Result<TelemetryEvent, Status>>;

    async fn subscribe_telemetry(
        &self,
        request: Request<SubscribeTelemetryRequest>,
    ) -> Result<Response<Self::SubscribeTelemetryStream>, Status> {
        let req = request.into_inner();
        let (tx, rx) = tokio::sync::mpsc::channel(1000);  // Larger buffer for telemetry
        
        self.manager.subscribe_telemetry(
            &req.device_id,
            &req.telemetry_type,
            req.max_rate_hz,
            move |device_id, telemetry_type, payload, timestamp_us| {
                let event = TelemetryEvent {
                    device_id,
                    telemetry_type,
                    payload,
                    timestamp_us,
                };
                let _ = tx.blocking_send(Ok(event));
            },
        );
        
        Ok(Response::new(tokio_stream::wrappers::ReceiverStream::new(rx)))
    }
}

/// 启动 gRPC 服务器
pub async fn run_server(
    port: u16,
    mode: String,
    router: Option<String>,
) -> Result<(), Box<dyn std::error::Error>> {
    let addr: SocketAddr = format!("0.0.0.0:{}", port).parse()?;
    
    // Create device manager
    let device_manager = Arc::new(DeviceManagerImpl::new());
    
    // Create services
    let sidecar_service = ZenohSidecarService::new(device_manager.clone());
    let device_service = DeviceManagerService::new(device_manager);
    
    info!("Starting gRPC server on {}", addr);
    
    Server::builder()
        .add_service(ZenohSidecarServer::new(sidecar_service))
        .add_service(DeviceManagerServer::new(device_service))
        .serve(addr)
        .await?;
    
    Ok(())
}
