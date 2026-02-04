// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "ZhoDataManager.h"
#include "DeviceActor.h"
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

protected:
	UFUNCTION()
	void OnDeviceAdded(const FDeviceState& State);

	UFUNCTION()
	void OnDeviceUpdated(const FDeviceState& State);

	UFUNCTION()
	void OnDeviceRemoved(const FString& DeviceId);

	/** 创建设备 Actor */
	UFUNCTION(BlueprintNativeEvent, Category = "Zho")
	ADeviceActor* SpawnDeviceActor(const FDeviceState& State);

	UPROPERTY()
	UZhoDataManager* DataManager;

	UPROPERTY()
	TMap<FString, ADeviceActor*> DeviceActors;
};
