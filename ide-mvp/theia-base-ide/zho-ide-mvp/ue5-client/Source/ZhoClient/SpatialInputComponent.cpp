// Copyright Zho IDE. All Rights Reserved.

#include "SpatialInputComponent.h"
#include "ZhoClient.h"
#include "GameFramework/PlayerController.h"
#include "Camera/CameraComponent.h"
#include "DrawDebugHelpers.h"
#include "Kismet/GameplayStatics.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

USpatialInputComponent::USpatialInputComponent()
	: InputSource(TEXT("ring"))
	, TraceDistance(50000.0f)     // 500m (UE5 单位: cm)
	, TraceChannel(ECC_Visibility)
	, TargetEntityType(TEXT("robot"))
	, bAutoTrace(false)
	, AutoTraceInterval(0.5f)
	, bDrawDebugPoint(true)
	, DebugPointDuration(5.0f)
	, WebSocket(nullptr)
	, LastAutoTraceTime(0.0f)
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false; // 默认不 tick，启用 bAutoTrace 后开启
}

void USpatialInputComponent::BeginPlay()
{
	Super::BeginPlay();

	if (bAutoTrace)
	{
		PrimaryComponentTick.SetTickFunctionEnable(true);
	}
}

void USpatialInputComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);

	if (!bAutoTrace) return;

	// 按间隔自动追踪打点
	float CurrentTime = GetWorld()->GetTimeSeconds();
	if (CurrentTime - LastAutoTraceTime >= AutoTraceInterval)
	{
		TryPlacePoint();
		LastAutoTraceTime = CurrentTime;
	}
}

bool USpatialInputComponent::TryPlacePoint()
{
	FHitResult HitResult;
	if (PerformTrace(HitResult))
	{
		FVector HitLocation = HitResult.ImpactPoint;

		// 触发蓝图事件
		OnSpatialPointPlaced.Broadcast(HitLocation, HitResult);

		// 发送到 IDE
		SendPointToIDE(HitLocation, &HitResult);

		// 调试可视化
		if (bDrawDebugPoint)
		{
			DrawDebugMarker(HitLocation);
		}

		UE_LOG(LogZhoClient, Log, TEXT("[SpatialInput] Point placed at (%s), hit: %s"),
			*HitLocation.ToString(),
			*HitResult.GetActor()->GetName());

		return true;
	}

	UE_LOG(LogZhoClient, Verbose, TEXT("[SpatialInput] Trace missed"));
	return false;
}

void USpatialInputComponent::PlacePointAtLocation(FVector WorldLocation)
{
	// 触发蓝图事件（无 HitResult）
	FHitResult EmptyHit;
	OnSpatialPointPlaced.Broadcast(WorldLocation, EmptyHit);

	// 发送到 IDE
	SendPointToIDE(WorldLocation);

	// 调试可视化
	if (bDrawDebugPoint)
	{
		DrawDebugMarker(WorldLocation);
	}

	UE_LOG(LogZhoClient, Log, TEXT("[SpatialInput] Point placed at (%s) [direct]"),
		*WorldLocation.ToString());
}

void USpatialInputComponent::SetWebSocket(UZhoWebSocket* InWebSocket)
{
	WebSocket = InWebSocket;
	UE_LOG(LogZhoClient, Log, TEXT("[SpatialInput] WebSocket set"));
}

bool USpatialInputComponent::PerformTrace(FHitResult& OutHit) const
{
	APlayerController* PC = UGameplayStatics::GetPlayerController(GetWorld(), 0);
	if (!PC) return false;

	FVector TraceStart;
	FVector TraceDirection;

	// 获取摄像机/控制器的位置和朝向
	FRotator ViewRotation;
	PC->GetPlayerViewPoint(TraceStart, ViewRotation);
	TraceDirection = ViewRotation.Vector();

	FVector TraceEnd = TraceStart + TraceDirection * TraceDistance;

	FCollisionQueryParams QueryParams;
	QueryParams.AddIgnoredActor(GetOwner()); // 忽略自身
	QueryParams.bTraceComplex = false;

	return GetWorld()->LineTraceSingleByChannel(
		OutHit,
		TraceStart,
		TraceEnd,
		TraceChannel,
		QueryParams
	);
}

void USpatialInputComponent::SendPointToIDE(const FVector& Location, const FHitResult* HitResult)
{
	if (!WebSocket || !WebSocket->IsConnected())
	{
		UE_LOG(LogZhoClient, Warning, TEXT("[SpatialInput] Cannot send: WebSocket not connected"));
		return;
	}

	// 构建 JSON 消息
	// 注意: UZhoWebSocket::SendJson 使用 TMap<FString, FString>，值为字符串类型
	TMap<FString, FString> Data;
	Data.Add(TEXT("source"), InputSource);
	Data.Add(TEXT("x"), FString::SanitizeFloat(Location.X));
	Data.Add(TEXT("y"), FString::SanitizeFloat(Location.Y));
	Data.Add(TEXT("z"), FString::SanitizeFloat(Location.Z));

	if (!TargetEntity.IsEmpty())
	{
		Data.Add(TEXT("targetEntity"), TargetEntity);
	}

	if (!TargetEntityType.IsEmpty())
	{
		Data.Add(TEXT("targetEntityType"), TargetEntityType);
	}

	// 如果有碰撞结果，附加额外信息
	if (HitResult && HitResult->GetActor())
	{
		Data.Add(TEXT("hitActor"), HitResult->GetActor()->GetName());
		Data.Add(TEXT("hitNormalX"), FString::SanitizeFloat(HitResult->ImpactNormal.X));
		Data.Add(TEXT("hitNormalY"), FString::SanitizeFloat(HitResult->ImpactNormal.Y));
		Data.Add(TEXT("hitNormalZ"), FString::SanitizeFloat(HitResult->ImpactNormal.Z));
	}

	WebSocket->SendJson(TEXT("spatial_point"), Data);

	UE_LOG(LogZhoClient, Log, TEXT("[SpatialInput] Sent spatial_point to IDE: (%s)"),
		*Location.ToString());
}

void USpatialInputComponent::DrawDebugMarker(const FVector& Location) const
{
	// 画一个目标点标记
	DrawDebugSphere(GetWorld(), Location, 15.0f, 12, FColor::Cyan, false, DebugPointDuration, 0, 2.0f);

	// 画一个十字线
	const float CrossSize = 30.0f;
	DrawDebugLine(GetWorld(), Location - FVector(CrossSize, 0, 0), Location + FVector(CrossSize, 0, 0), FColor::Cyan, false, DebugPointDuration, 0, 1.5f);
	DrawDebugLine(GetWorld(), Location - FVector(0, CrossSize, 0), Location + FVector(0, CrossSize, 0), FColor::Cyan, false, DebugPointDuration, 0, 1.5f);
	DrawDebugLine(GetWorld(), Location + FVector(0, 0, 5), Location + FVector(0, 0, 100), FColor::Green, false, DebugPointDuration, 0, 1.0f); // 向上的指示线
}
