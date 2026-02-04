# Sprint 4: UE5 集成

> 时长：1 周 | 状态：✅ 已完成  
> 前置依赖：Sprint 1, Sprint 3 (部分)

## 🎯 Sprint 目标

创建 UE5 态势感知客户端，实现 3D 场景和设备可视化。

---

## 📋 任务清单

| # | 任务 | 优先级 | 工作量 | 状态 |
|---|------|--------|--------|------|
| 4.1 | UE5 项目创建 | P0 | 0.5d | ✅ |
| 4.2 | Zenoh 通信插件 (方案选择) | P0 | 1.5d | ✅ |
| 4.3 | 基础 3D 场景搭建 | P0 | 1d | ✅ |
| 4.4 | 设备 Actor 模型 | P0 | 1d | ✅ |
| 4.5 | 遥测数据驱动移动 | P0 | 1d | ✅ |
| 4.6 | UE-Node.js 联调 | P0 | 0.5d | ✅ |

---

## 📝 任务详情

### 4.1 UE5 项目创建

**目标**: 创建 UE5 C++ 项目

**步骤**:
1. 打开 UE5 (推荐 5.3+)
2. 新建项目:
   - 模板: 空白项目
   - 类型: C++
   - 名称: ZhoClient
3. 启用插件:
   - WebSockets (内置)
   - JSON (内置)

**项目结构**:
```
ue5-client/
├── Source/
│   └── ZhoClient/
│       ├── ZhoClient.Build.cs
│       ├── ZhoClient.h
│       ├── ZhoClient.cpp
│       ├── ZhoWebSocket.h
│       ├── ZhoWebSocket.cpp
│       ├── ZhoDataManager.h
│       ├── ZhoDataManager.cpp
│       ├── DeviceActor.h
│       └── DeviceActor.cpp
├── Content/
│   ├── Maps/MainMap.umap
│   ├── Blueprints/
│   └── UI/
├── Config/
└── ZhoClient.uproject
```

**验收标准**:
- [ ] UE5 项目创建完成
- [ ] C++ 模块编译成功
- [ ] 编辑器可正常打开

---

### 4.2 Zenoh 通信插件

**方案选择**:

| 方案 | 延迟 | 复杂度 | 推荐阶段 |
|------|------|--------|---------|
| **REST + SSE** | ~50ms | 低 | MVP 首选 |
| **WebSocket (via Node.js)** | ~10ms | 中 | MVP 备选 |
| **Zenoh C++ 原生** | ~1ms | 高 | 后期优化 |

**MVP 方案**: REST + SSE (最简单)

**关键代码**: `ZhoRestClient.h`
```cpp
#pragma once

#include "CoreMinimal.h"
#include "Http.h"
#include "Interfaces/IHttpRequest.h"

DECLARE_DELEGATE_TwoParams(FOnDataReceived, const FString&, const FString&);

class ZHOCLIENT_API FZhoRestClient
{
public:
    FZhoRestClient();
    
    void SetBaseUrl(const FString& Url) { BaseUrl = Url; }
    
    // 发布数据
    void Put(const FString& Topic, const FString& Payload);
    
    // 获取数据
    void Get(const FString& Topic, TFunction<void(const FString&)> Callback);
    
    // SSE 订阅 (长轮询模拟)
    void Subscribe(const FString& Topic);
    
    // 委托
    FOnDataReceived OnDataReceived;

private:
    FString BaseUrl = "http://localhost:8080";
    TSharedPtr<IHttpRequest> ActiveRequest;
    
    void StartPolling(const FString& Topic);
};
```

**实现**: `ZhoRestClient.cpp`
```cpp
#include "ZhoRestClient.h"
#include "HttpModule.h"

FZhoRestClient::FZhoRestClient()
{
}

void FZhoRestClient::Put(const FString& Topic, const FString& Payload)
{
    TSharedRef<IHttpRequest> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(BaseUrl + "/" + Topic);
    Request->SetVerb("PUT");
    Request->SetContentAsString(Payload);
    Request->SetHeader("Content-Type", "application/json");
    Request->ProcessRequest();
}

void FZhoRestClient::Get(const FString& Topic, TFunction<void(const FString&)> Callback)
{
    TSharedRef<IHttpRequest> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(BaseUrl + "/" + Topic);
    Request->SetVerb("GET");
    Request->OnProcessRequestComplete().BindLambda(
        [Callback](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bSuccess)
        {
            if (bSuccess && Resp.IsValid())
            {
                Callback(Resp->GetContentAsString());
            }
        });
    Request->ProcessRequest();
}

void FZhoRestClient::Subscribe(const FString& Topic)
{
    // 使用轮询模拟 SSE
    StartPolling(Topic);
}

void FZhoRestClient::StartPolling(const FString& Topic)
{
    // 定时 GET 请求
    // 实际应使用 Timer 或 Tick
    Get(Topic, [this, Topic](const FString& Data)
    {
        OnDataReceived.ExecuteIfBound(Topic, Data);
        // 继续轮询
        StartPolling(Topic);
    });
}
```

**备选方案: WebSocket**

```cpp
// ZhoWebSocket.h
#pragma once

#include "CoreMinimal.h"
#include "IWebSocket.h"

class ZHOCLIENT_API FZhoWebSocket
{
public:
    void Connect(const FString& Url = TEXT("ws://localhost:8081"));
    void Send(const FString& Message);
    void Close();
    
    // 委托
    DECLARE_DELEGATE_OneParam(FOnMessage, const FString&);
    FOnMessage OnMessage;
    
private:
    TSharedPtr<IWebSocket> Socket;
};
```

**验收标准**:
- [ ] 通信方案选定
- [ ] 可连接 Node.js 服务
- [ ] 收发消息正常

---

### 4.3 基础 3D 场景搭建

**目标**: 创建态势感知的 3D 地图场景

**场景元素**:
1. **地形/地面**
   - 简单平面或高度图
   - 网格线辅助定位

2. **天空球**
   - BP_Sky_Sphere 或 HDRI 天空

3. **相机控制**
   - 俯视相机 (Top-Down)
   - 鼠标拖拽平移
   - 滚轮缩放

**蓝图/代码**:

```cpp
// ZhoPlayerController.h
UCLASS()
class AZhoPlayerController : public APlayerController
{
    GENERATED_BODY()
    
public:
    virtual void SetupInputComponent() override;
    
protected:
    void Pan(float X, float Y);
    void Zoom(float Delta);
    
private:
    FVector2D LastMousePos;
    float ZoomLevel = 1000.0f;
};
```

**验收标准**:
- [ ] 地面网格显示
- [ ] 相机可拖拽移动
- [ ] 滚轮缩放正常

---

### 4.4 设备 Actor 模型

**目标**: 创建可动态生成的设备 Actor

**关键代码**: `DeviceActor.h`
```cpp
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "DeviceActor.generated.h"

UENUM(BlueprintType)
enum class EDeviceState : uint8
{
    Unknown,
    Idle,
    Working,
    Error
};

UCLASS()
class ZHOCLIENT_API ADeviceActor : public AActor
{
    GENERATED_BODY()
    
public:
    ADeviceActor();
    
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly)
    FString DeviceId;
    
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly)
    FString DeviceType;
    
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly)
    EDeviceState State;
    
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly)
    float Battery;
    
    // 更新设备状态
    UFUNCTION(BlueprintCallable)
    void UpdateState(const FString& JsonData);
    
    // 平滑移动到目标位置
    UFUNCTION(BlueprintCallable)
    void MoveToLocation(FVector TargetLocation, float Speed);
    
protected:
    virtual void Tick(float DeltaTime) override;
    
private:
    UPROPERTY(VisibleAnywhere)
    UStaticMeshComponent* MeshComponent;
    
    UPROPERTY(VisibleAnywhere)
    UTextRenderComponent* LabelComponent;
    
    FVector TargetPos;
    bool bIsMoving;
};
```

**实现**: `DeviceActor.cpp`
```cpp
#include "DeviceActor.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"

ADeviceActor::ADeviceActor()
{
    PrimaryActorTick.bCanEverTick = true;
    
    // 创建网格组件 (默认立方体)
    MeshComponent = CreateDefaultSubobject<UStaticMeshComponent>("Mesh");
    RootComponent = MeshComponent;
    
    // 创建标签
    LabelComponent = CreateDefaultSubobject<UTextRenderComponent>("Label");
    LabelComponent->SetupAttachment(RootComponent);
    LabelComponent->SetRelativeLocation(FVector(0, 0, 100));
}

void ADeviceActor::UpdateState(const FString& JsonData)
{
    TSharedPtr<FJsonObject> JsonObject;
    TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonData);
    
    if (FJsonSerializer::Deserialize(Reader, JsonObject))
    {
        // 解析位置
        auto PoseObj = JsonObject->GetObjectField("pose");
        float X = PoseObj->GetNumberField("x") * 100; // m -> cm
        float Y = PoseObj->GetNumberField("y") * 100;
        float Z = PoseObj->GetNumberField("z") * 100;
        
        TargetPos = FVector(X, Y, Z);
        bIsMoving = true;
        
        // 解析其他状态
        Battery = JsonObject->GetNumberField("battery");
        
        FString StateStr = JsonObject->GetStringField("state");
        if (StateStr == "idle") State = EDeviceState::Idle;
        else if (StateStr == "working") State = EDeviceState::Working;
        else if (StateStr == "error") State = EDeviceState::Error;
    }
}

void ADeviceActor::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    
    if (bIsMoving)
    {
        FVector CurrentPos = GetActorLocation();
        FVector NewPos = FMath::VInterpTo(CurrentPos, TargetPos, DeltaTime, 5.0f);
        SetActorLocation(NewPos);
        
        if (FVector::Dist(NewPos, TargetPos) < 1.0f)
        {
            bIsMoving = false;
        }
    }
}
```

**验收标准**:
- [ ] Device Actor 可动态生成
- [ ] 显示设备 ID 标签
- [ ] 状态颜色可视化

---

### 4.5 遥测数据驱动移动

**目标**: 根据遥测数据实时更新设备位置

**数据管理器**: `ZhoDataManager.h`
```cpp
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZhoRestClient.h"
#include "ZhoDataManager.generated.h"

UCLASS()
class ZHOCLIENT_API AZhoDataManager : public AActor
{
    GENERATED_BODY()
    
public:
    AZhoDataManager();
    
    virtual void BeginPlay() override;
    virtual void Tick(float DeltaTime) override;
    
    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    FString ZenohRestUrl = "http://localhost:8080";
    
    UPROPERTY(EditAnywhere, BlueprintReadWrite)
    TSubclassOf<AActor> DeviceActorClass;
    
protected:
    void OnDeviceStateReceived(const FString& Topic, const FString& Data);
    
private:
    TUniquePtr<FZhoRestClient> RestClient;
    TMap<FString, AActor*> DeviceActors;
    
    float PollTimer = 0;
    float PollInterval = 0.1f; // 100ms
};
```

**实现**: `ZhoDataManager.cpp`
```cpp
#include "ZhoDataManager.h"
#include "DeviceActor.h"

AZhoDataManager::AZhoDataManager()
{
    PrimaryActorTick.bCanEverTick = true;
}

void AZhoDataManager::BeginPlay()
{
    Super::BeginPlay();
    
    RestClient = MakeUnique<FZhoRestClient>();
    RestClient->SetBaseUrl(ZenohRestUrl);
    RestClient->OnDataReceived.BindUObject(this, &AZhoDataManager::OnDeviceStateReceived);
}

void AZhoDataManager::Tick(float DeltaTime)
{
    Super::Tick(DeltaTime);
    
    // 定时轮询设备状态
    PollTimer += DeltaTime;
    if (PollTimer >= PollInterval)
    {
        PollTimer = 0;
        RestClient->Get("zho/device/*/state", [this](const FString& Data)
        {
            OnDeviceStateReceived("zho/device/state", Data);
        });
    }
}

void AZhoDataManager::OnDeviceStateReceived(const FString& Topic, const FString& Data)
{
    // 解析 JSON 数组
    TArray<TSharedPtr<FJsonValue>> JsonArray;
    TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Data);
    
    if (FJsonSerializer::Deserialize(Reader, JsonArray))
    {
        for (auto& JsonValue : JsonArray)
        {
            auto DeviceObj = JsonValue->AsObject();
            FString DeviceId = DeviceObj->GetStringField("deviceId");
            
            // 查找或创建 Actor
            AActor** ExistingActor = DeviceActors.Find(DeviceId);
            ADeviceActor* DeviceActor;
            
            if (ExistingActor)
            {
                DeviceActor = Cast<ADeviceActor>(*ExistingActor);
            }
            else
            {
                // 生成新 Actor
                FActorSpawnParameters Params;
                DeviceActor = GetWorld()->SpawnActor<ADeviceActor>(
                    DeviceActorClass, FVector::ZeroVector, FRotator::ZeroRotator, Params);
                DeviceActor->DeviceId = DeviceId;
                DeviceActors.Add(DeviceId, DeviceActor);
            }
            
            // 更新状态
            FString JsonStr;
            TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&JsonStr);
            FJsonSerializer::Serialize(DeviceObj.ToSharedRef(), Writer);
            DeviceActor->UpdateState(JsonStr);
        }
    }
}
```

**验收标准**:
- [ ] 新设备自动生成 Actor
- [ ] 位置随遥测实时更新
- [ ] 移动平滑无跳变

---

### 4.6 UE-Node.js 联调

**目标**: 验证完整数据流

**测试步骤**:

1. **启动服务**
   ```bash
   # zenohd
   zenohd --config zenoh-config.json5
   
   # Node.js (Theia)
   yarn start:electron
   
   # 设备模拟器
   cd external-nodes/device-simulator && yarn start
   ```

2. **启动 UE5**
   - 打开 MainMap
   - 点击 Play

3. **验证**
   - 模拟无人机发送位置
   - UE5 中出现无人机 Actor
   - Actor 随位置移动

**延迟测试**:
```
设备模拟器发送时间戳 → UE5 收到时间戳 → 计算差值
目标: < 200ms
```

**验收标准**:
- [ ] UE5 连接 Node.js 成功
- [ ] 设备 Actor 正确显示
- [ ] 位置更新延迟 < 200ms
- [ ] 运行 10 分钟无崩溃

---

## 🎁 Sprint 交付物

- [ ] UE5 客户端连接 Node.js
- [ ] 3D 场景显示模拟无人机
- [ ] 无人机位置随遥测数据实时更新

---

## 📊 技术验证点

本 Sprint 需要验证：

- [ ] UE5 HTTP/WebSocket 通信稳定性？
- [ ] 设备 Actor 动态生成性能？
- [ ] 遥测数据更新帧率满足需求？

---

## 🔗 依赖关系

```
Sprint 1 (WebSocket 服务)
    │
Sprint 3 (设备模拟器)
    │
    ▼
Sprint 4 (UE5 集成) ──► Sprint 5 (端到端联调)
```

---

## ⚠️ 风险与应对

| 风险 | 应对措施 |
|------|---------|
| UE5 编译慢 | 使用 Hot Reload, 蓝图优先 |
| HTTP 延迟高 | 后期升级 WebSocket |
| Actor 生成卡顿 | 使用对象池 |

---

*更新时间: 2026-01-30*
