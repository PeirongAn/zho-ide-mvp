// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "ZhoWebSocket.h"
#include "ZhoDataManager.generated.h"

/** 设备状态 */
USTRUCT(BlueprintType)
struct FDeviceState
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FString DeviceId;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FString DeviceType;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FVector Position;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FRotator Rotation;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FVector Velocity;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FString Status;

	UPROPERTY(BlueprintReadOnly, Category = "Device")
	int64 LastUpdate;

	FDeviceState()
		: Position(FVector::ZeroVector)
		, Rotation(FRotator::ZeroRotator)
		, Velocity(FVector::ZeroVector)
		, Status(TEXT("unknown"))
		, LastUpdate(0)
	{
	}
};

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnDeviceUpdated, const FDeviceState&, State);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnDeviceAdded, const FDeviceState&, State);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FOnDeviceRemoved, const FString&, DeviceId);

/**
 * 数据管理器 - 管理设备状态
 */
UCLASS(BlueprintType, Blueprintable)
class ZHOCLIENT_API UZhoDataManager : public UObject
{
	GENERATED_BODY()

public:
	UZhoDataManager();

	/** 初始化并连接 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void Initialize(const FString& ServerUrl = TEXT("ws://localhost:8081"));

	/** 关闭连接 */
	UFUNCTION(BlueprintCallable, Category = "Zho")
	void Shutdown();

	/** 获取所有设备 */
	UFUNCTION(BlueprintPure, Category = "Zho")
	TArray<FDeviceState> GetAllDevices() const;

	/** 获取指定设备 */
	UFUNCTION(BlueprintPure, Category = "Zho")
	bool GetDevice(const FString& DeviceId, FDeviceState& OutState) const;

	/** 设备更新事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnDeviceUpdated OnDeviceUpdated;

	/** 设备添加事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnDeviceAdded OnDeviceAdded;

	/** 设备移除事件 */
	UPROPERTY(BlueprintAssignable, Category = "Zho|Events")
	FOnDeviceRemoved OnDeviceRemoved;

	/** 获取内部 WebSocket 实例（供 SpatialInputComponent 等共享使用） */
	UFUNCTION(BlueprintPure, Category = "Zho")
	UZhoWebSocket* GetWebSocket() const { return WebSocket; }

private:
	UFUNCTION()
	void OnMessageReceived(const FString& Message);

	void ProcessDeviceState(const TSharedPtr<FJsonObject>& JsonData);

	UPROPERTY()
	UZhoWebSocket* WebSocket;

	TMap<FString, FDeviceState> Devices;
};
