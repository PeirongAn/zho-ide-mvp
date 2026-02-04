// Copyright Zho IDE. All Rights Reserved.

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZhoDataManager.h"
#include "DeviceActor.generated.h"

/**
 * 设备 Actor - 在 3D 场景中表示一个设备
 */
UCLASS(BlueprintType, Blueprintable)
class ZHOCLIENT_API ADeviceActor : public AActor
{
	GENERATED_BODY()
	
public:	
	ADeviceActor();

	virtual void Tick(float DeltaTime) override;

	/** 设置设备 ID */
	UFUNCTION(BlueprintCallable, Category = "Device")
	void SetDeviceId(const FString& InDeviceId);

	/** 更新设备状态 */
	UFUNCTION(BlueprintCallable, Category = "Device")
	void UpdateState(const FDeviceState& NewState);

	/** 获取设备 ID */
	UFUNCTION(BlueprintPure, Category = "Device")
	FString GetDeviceId() const { return DeviceId; }

	/** 获取设备类型 */
	UFUNCTION(BlueprintPure, Category = "Device")
	FString GetDeviceType() const { return CurrentState.DeviceType; }

protected:
	virtual void BeginPlay() override;

	/** 插值移动到目标位置 */
	UFUNCTION(BlueprintNativeEvent, Category = "Device")
	void InterpToTarget(float DeltaTime);

	/** 设备状态变化时调用 */
	UFUNCTION(BlueprintImplementableEvent, Category = "Device")
	void OnStateChanged(const FDeviceState& State);

	/** 设备 ID */
	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FString DeviceId;

	/** 当前状态 */
	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FDeviceState CurrentState;

	/** 目标位置 */
	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FVector TargetPosition;

	/** 目标旋转 */
	UPROPERTY(BlueprintReadOnly, Category = "Device")
	FRotator TargetRotation;

	/** 插值速度 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Device|Movement")
	float InterpSpeed;

	/** 是否启用插值 */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Device|Movement")
	bool bEnableInterpolation;

	/** 根组件 */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Components")
	USceneComponent* RootSceneComponent;
};
