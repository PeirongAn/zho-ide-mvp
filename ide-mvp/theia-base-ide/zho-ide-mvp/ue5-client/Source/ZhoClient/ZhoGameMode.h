// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ZhoDataManager.h"
#include "DeviceActor.h"
#include "SpatialInputComponent.h"
#include "ZhoGameMode.generated.h"

/**
 * Zho Game Mode - 管理场景和设备
 */
UCLASS()
class ZHOCLIENT_API AZhoGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AZhoGameMode();

	virtual void StartPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	/** 服务器 URL */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zho")
	FString ServerUrl;

	/** 默认设备 Actor 类 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zho")
	TSubclassOf<ADeviceActor> DefaultDeviceActorClass;

	/** 获取 SpatialInput 组件（供蓝图使用） */
	UFUNCTION(BlueprintPure, Category = "Zho")
	USpatialInputComponent* GetSpatialInput() const { return SpatialInput; }

	/** 获取 WebSocket 连接（供蓝图使用） */
	UFUNCTION(BlueprintPure, Category = "Zho")
	UZhoWebSocket* GetWebSocket() const;

protected:
	UFUNCTION()
	void OnDeviceAdded(const FDeviceState& State);

	UFUNCTION()
	void OnDeviceUpdated(const FDeviceState& State);

	UFUNCTION()
	void OnDeviceRemoved(const FString& DeviceId);

	/** 空间打点回调 */
	UFUNCTION()
	void OnSpatialPointPlaced(FVector Location, FHitResult HitResult);

	/** 创建设备 Actor */
	UFUNCTION(BlueprintNativeEvent, Category = "Zho")
	ADeviceActor* SpawnDeviceActor(const FDeviceState& State);

	UPROPERTY()
	UZhoDataManager* DataManager;

	UPROPERTY()
	USpatialInputComponent* SpatialInput;

	UPROPERTY()
	TMap<FString, ADeviceActor*> DeviceActors;
};
