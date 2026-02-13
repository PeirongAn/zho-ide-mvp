// Copyright Zho IDE. All Rights Reserved.

#include "ZhoGameMode.h"
#include "ZhoClient.h"

AZhoGameMode::AZhoGameMode()
	: ServerUrl(TEXT("ws://localhost:8081"))
{
}

void AZhoGameMode::StartPlay()
{
	Super::StartPlay();

	// 创建数据管理器
	DataManager = NewObject<UZhoDataManager>(this);
	DataManager->OnDeviceAdded.AddDynamic(this, &AZhoGameMode::OnDeviceAdded);
	DataManager->OnDeviceUpdated.AddDynamic(this, &AZhoGameMode::OnDeviceUpdated);
	DataManager->OnDeviceRemoved.AddDynamic(this, &AZhoGameMode::OnDeviceRemoved);
	DataManager->Initialize(ServerUrl);

	// 创建空间输入组件并连接到 WebSocket（与 DataManager 共享同一连接）
	SpatialInput = NewObject<USpatialInputComponent>(this);
	SpatialInput->RegisterComponent();
	SpatialInput->SetWebSocket(DataManager->GetWebSocket());
	SpatialInput->OnSpatialPointPlaced.AddDynamic(this, &AZhoGameMode::OnSpatialPointPlaced);

	UE_LOG(LogZhoClient, Log, TEXT("ZhoGameMode started, connecting to %s"), *ServerUrl);
}

UZhoWebSocket* AZhoGameMode::GetWebSocket() const
{
	if (DataManager)
	{
		return DataManager->GetWebSocket();
	}
	return nullptr;
}

void AZhoGameMode::OnSpatialPointPlaced(FVector Location, FHitResult HitResult)
{
	UE_LOG(LogZhoClient, Log, TEXT("[GameMode] Spatial point placed at (%s)"),
		*Location.ToString());

	// 查找最近的 DeviceActor 作为可能的目标（可选逻辑）
	float MinDist = MAX_FLT;
	FString NearestDeviceId;
	for (const auto& Pair : DeviceActors)
	{
		if (Pair.Value)
		{
			float Dist = FVector::Dist(Location, Pair.Value->GetActorLocation());
			if (Dist < MinDist)
			{
				MinDist = Dist;
				NearestDeviceId = Pair.Key;
			}
		}
	}

	if (!NearestDeviceId.IsEmpty())
	{
		UE_LOG(LogZhoClient, Log, TEXT("[GameMode] Nearest device to point: %s (%.1f cm)"),
			*NearestDeviceId, MinDist);
	}
}

void AZhoGameMode::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (DataManager)
	{
		DataManager->Shutdown();
	}

	// 清理 Actors
	for (auto& Pair : DeviceActors)
	{
		if (Pair.Value && !Pair.Value->IsPendingKillPending())
		{
			Pair.Value->Destroy();
		}
	}
	DeviceActors.Empty();

	Super::EndPlay(EndPlayReason);
}

void AZhoGameMode::OnDeviceAdded(const FDeviceState& State)
{
	if (DeviceActors.Contains(State.DeviceId))
	{
		UE_LOG(LogZhoClient, Warning, TEXT("Device already exists: %s"), *State.DeviceId);
		return;
	}

	ADeviceActor* NewActor = SpawnDeviceActor(State);
	if (NewActor)
	{
		DeviceActors.Add(State.DeviceId, NewActor);
		UE_LOG(LogZhoClient, Log, TEXT("Spawned device actor: %s"), *State.DeviceId);
	}
}

void AZhoGameMode::OnDeviceUpdated(const FDeviceState& State)
{
	ADeviceActor** FoundActor = DeviceActors.Find(State.DeviceId);
	if (FoundActor && *FoundActor)
	{
		(*FoundActor)->UpdateState(State);
	}
}

void AZhoGameMode::OnDeviceRemoved(const FString& DeviceId)
{
	ADeviceActor* Actor = nullptr;
	if (DeviceActors.RemoveAndCopyValue(DeviceId, Actor) && Actor)
	{
		Actor->Destroy();
		UE_LOG(LogZhoClient, Log, TEXT("Removed device actor: %s"), *DeviceId);
	}
}

ADeviceActor* AZhoGameMode::SpawnDeviceActor_Implementation(const FDeviceState& State)
{
	TSubclassOf<ADeviceActor> ActorClass = DefaultDeviceActorClass;
	if (!ActorClass)
	{
		ActorClass = ADeviceActor::StaticClass();
	}

	FActorSpawnParameters SpawnParams;
	SpawnParams.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;

	// 初始位置
	const float Scale = 100.0f;
	FVector SpawnLocation(
		State.Position.X * Scale,
		State.Position.Y * Scale,
		State.Position.Z * Scale
	);

	ADeviceActor* NewActor = GetWorld()->SpawnActor<ADeviceActor>(
		ActorClass, 
		SpawnLocation, 
		State.Rotation, 
		SpawnParams
	);

	if (NewActor)
	{
		NewActor->SetDeviceId(State.DeviceId);
		NewActor->UpdateState(State);
	}

	return NewActor;
}
