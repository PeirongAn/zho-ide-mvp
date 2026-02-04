// Copyright Zho IDE. All Rights Reserved.

#include "DeviceActor.h"
#include "ZhoClient.h"

ADeviceActor::ADeviceActor()
	: InterpSpeed(5.0f)
	, bEnableInterpolation(true)
{
	PrimaryActorTick.bCanEverTick = true;

	RootSceneComponent = CreateDefaultSubobject<USceneComponent>(TEXT("RootScene"));
	RootComponent = RootSceneComponent;
}

void ADeviceActor::BeginPlay()
{
	Super::BeginPlay();
	
	TargetPosition = GetActorLocation();
	TargetRotation = GetActorRotation();
}

void ADeviceActor::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);

	if (bEnableInterpolation)
	{
		InterpToTarget(DeltaTime);
	}
}

void ADeviceActor::SetDeviceId(const FString& InDeviceId)
{
	DeviceId = InDeviceId;
	UE_LOG(LogZhoClient, Log, TEXT("DeviceActor assigned ID: %s"), *DeviceId);
}

void ADeviceActor::UpdateState(const FDeviceState& NewState)
{
	CurrentState = NewState;

	// 坐标系转换: Zenoh (Y-up) -> UE5 (Z-up)
	// 并放大比例以匹配 UE5 场景
	const float Scale = 100.0f; // 1m = 100 UE units
	TargetPosition = FVector(
		NewState.Position.X * Scale,
		NewState.Position.Y * Scale,
		NewState.Position.Z * Scale
	);

	TargetRotation = NewState.Rotation;

	if (!bEnableInterpolation)
	{
		SetActorLocationAndRotation(TargetPosition, TargetRotation);
	}

	OnStateChanged(NewState);
}

void ADeviceActor::InterpToTarget_Implementation(float DeltaTime)
{
	// 位置插值
	FVector CurrentLocation = GetActorLocation();
	FVector NewLocation = FMath::VInterpTo(CurrentLocation, TargetPosition, DeltaTime, InterpSpeed);
	
	// 旋转插值
	FRotator CurrentRotation = GetActorRotation();
	FRotator NewRotation = FMath::RInterpTo(CurrentRotation, TargetRotation, DeltaTime, InterpSpeed);

	SetActorLocationAndRotation(NewLocation, NewRotation);
}
