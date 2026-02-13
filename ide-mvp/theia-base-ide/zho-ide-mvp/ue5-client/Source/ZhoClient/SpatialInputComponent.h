// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "ZhoWebSocket.h"
#include "SpatialInputComponent.generated.h"

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FOnSpatialPointPlaced, FVector, Location, FHitResult, HitResult);

/**
 * 空间输入组件 - 处理指环/手柄在 3D 场景中的打点交互
 *
 * 使用方式：
 * 1. 将此组件添加到 Pawn/Character
 * 2. 绑定 OnSpatialPointPlaced 事件来接收打点回调
 * 3. 调用 TryPlacePoint() 执行一次射线检测 + 打点
 *    或设置 bAutoTrace = true 自动跟踪（用于指环持续追踪模式）
 *
 * 打点数据会自动通过 WebSocket 发送给 IDE 后端，
 * 消息格式: { type: "spatial_point", data: { x, y, z, source, ... } }
 */
UCLASS(ClassGroup=(Zho), meta=(BlueprintSpawnableComponent))
class ZHOCLIENT_API USpatialInputComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	USpatialInputComponent();

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	// ===== 配置 =====

	/** 输入来源标识 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	FString InputSource;

	/** 射线检测最大距离 (cm) */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	float TraceDistance;

	/** 射线检测通道 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	TEnumAsByte<ECollisionChannel> TraceChannel;

	/** 目标设备实体 ID（如 "dog-01"），留空则由 IDE 自动匹配 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	FString TargetEntity;

	/** 目标设备实体类型（如 "robot"） */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	FString TargetEntityType;

	/** 是否自动持续追踪（指环悬停模式） */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input")
	bool bAutoTrace;

	/** 自动追踪模式下的发送间隔（秒），防止刷屏 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input", meta = (EditCondition = "bAutoTrace"))
	float AutoTraceInterval;

	/** 是否在打点位置显示调试球体 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input|Debug")
	bool bDrawDebugPoint;

	/** 调试球体持续时间（秒） */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Spatial Input|Debug")
	float DebugPointDuration;

	// ===== 方法 =====

	/**
	 * 执行一次射线检测打点
	 * 从摄像机/控制器位置向前方发射射线，命中地面/物体后生成打点事件
	 * @return 是否成功打点
	 */
	UFUNCTION(BlueprintCallable, Category = "Spatial Input")
	bool TryPlacePoint();

	/**
	 * 直接指定坐标打点（不需要射线检测）
	 * 适用于指环SDK 直接返回世界坐标的场景
	 */
	UFUNCTION(BlueprintCallable, Category = "Spatial Input")
	void PlacePointAtLocation(FVector WorldLocation);

	/**
	 * 设置 WebSocket 连接（用于发送打点数据到 IDE）
	 */
	UFUNCTION(BlueprintCallable, Category = "Spatial Input")
	void SetWebSocket(UZhoWebSocket* InWebSocket);

	// ===== 事件 =====

	/** 打点成功事件 — 蓝图可绑定 */
	UPROPERTY(BlueprintAssignable, Category = "Spatial Input|Events")
	FOnSpatialPointPlaced OnSpatialPointPlaced;

protected:
	virtual void BeginPlay() override;

	/** 执行射线检测 */
	bool PerformTrace(FHitResult& OutHit) const;

	/** 发送打点数据到 IDE */
	void SendPointToIDE(const FVector& Location, const FHitResult* HitResult = nullptr);

	/** 在场景中画调试标记 */
	void DrawDebugMarker(const FVector& Location) const;

	UPROPERTY()
	UZhoWebSocket* WebSocket;

	float LastAutoTraceTime;
};
