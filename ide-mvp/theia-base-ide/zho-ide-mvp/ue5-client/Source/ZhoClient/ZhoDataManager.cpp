// Copyright Zho IDE. All Rights Reserved.

#include "ZhoDataManager.h"
#include "ZhoClient.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

UZhoDataManager::UZhoDataManager()
	: WebSocket(nullptr)
{
}

void UZhoDataManager::Initialize(const FString& ServerUrl)
{
	if (WebSocket)
	{
		UE_LOG(LogZhoClient, Warning, TEXT("DataManager already initialized"));
		return;
	}

	WebSocket = NewObject<UZhoWebSocket>(this);
	WebSocket->OnMessage.AddDynamic(this, &UZhoDataManager::OnMessageReceived);
	WebSocket->Connect(ServerUrl);

	UE_LOG(LogZhoClient, Log, TEXT("ZhoDataManager initialized"));
}

void UZhoDataManager::Shutdown()
{
	if (WebSocket)
	{
		WebSocket->Disconnect();
		WebSocket = nullptr;
	}
	Devices.Empty();
}

TArray<FDeviceState> UZhoDataManager::GetAllDevices() const
{
	TArray<FDeviceState> Result;
	for (const auto& Pair : Devices)
	{
		Result.Add(Pair.Value);
	}
	return Result;
}

bool UZhoDataManager::GetDevice(const FString& DeviceId, FDeviceState& OutState) const
{
	const FDeviceState* Found = Devices.Find(DeviceId);
	if (Found)
	{
		OutState = *Found;
		return true;
	}
	return false;
}

void UZhoDataManager::OnMessageReceived(const FString& Message)
{
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Message);
	TSharedPtr<FJsonObject> JsonObject;

	if (!FJsonSerializer::Deserialize(Reader, JsonObject) || !JsonObject.IsValid())
	{
		UE_LOG(LogZhoClient, Warning, TEXT("Failed to parse JSON message"));
		return;
	}

	FString Type = JsonObject->GetStringField(TEXT("type"));

	if (Type == TEXT("device_state"))
	{
		TSharedPtr<FJsonObject> Data = JsonObject->GetObjectField(TEXT("data"));
		if (Data.IsValid())
		{
			ProcessDeviceState(Data);
		}
	}
	else if (Type == TEXT("device_removed"))
	{
		FString DeviceId = JsonObject->GetObjectField(TEXT("data"))->GetStringField(TEXT("deviceId"));
		if (Devices.Remove(DeviceId) > 0)
		{
			OnDeviceRemoved.Broadcast(DeviceId);
			UE_LOG(LogZhoClient, Log, TEXT("Device removed: %s"), *DeviceId);
		}
	}
}

void UZhoDataManager::ProcessDeviceState(const TSharedPtr<FJsonObject>& JsonData)
{
	FString DeviceId = JsonData->GetStringField(TEXT("deviceId"));
	bool bIsNewDevice = !Devices.Contains(DeviceId);

	FDeviceState& State = Devices.FindOrAdd(DeviceId);
	State.DeviceId = DeviceId;
	State.DeviceType = JsonData->GetStringField(TEXT("deviceType"));
	State.Status = JsonData->GetStringField(TEXT("status"));
	State.LastUpdate = FDateTime::UtcNow().ToUnixTimestamp() * 1000;

	// 解析位置
	if (JsonData->HasField(TEXT("position")))
	{
		TSharedPtr<FJsonObject> PosObj = JsonData->GetObjectField(TEXT("position"));
		State.Position.X = PosObj->GetNumberField(TEXT("x"));
		State.Position.Y = PosObj->GetNumberField(TEXT("y"));
		State.Position.Z = PosObj->GetNumberField(TEXT("z"));
	}

	// 解析旋转 (从航向角转换)
	if (JsonData->HasField(TEXT("heading")))
	{
		double Heading = JsonData->GetNumberField(TEXT("heading"));
		State.Rotation = FRotator(0, Heading, 0);
	}

	// 解析速度
	if (JsonData->HasField(TEXT("velocity")))
	{
		TSharedPtr<FJsonObject> VelObj = JsonData->GetObjectField(TEXT("velocity"));
		State.Velocity.X = VelObj->GetNumberField(TEXT("x"));
		State.Velocity.Y = VelObj->GetNumberField(TEXT("y"));
		State.Velocity.Z = VelObj->GetNumberField(TEXT("z"));
	}

	if (bIsNewDevice)
	{
		OnDeviceAdded.Broadcast(State);
		UE_LOG(LogZhoClient, Log, TEXT("New device: %s (%s)"), *DeviceId, *State.DeviceType);
	}
	else
	{
		OnDeviceUpdated.Broadcast(State);
	}
}
