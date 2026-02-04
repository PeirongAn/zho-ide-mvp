// Copyright Zho IDE. All Rights Reserved.

#include "ZhoWebSocket.h"
#include "ZhoClient.h"
#include "WebSocketsModule.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

UZhoWebSocket::UZhoWebSocket()
	: bIsConnected(false)
{
}

UZhoWebSocket::~UZhoWebSocket()
{
	Disconnect();
}

void UZhoWebSocket::Connect(const FString& Url)
{
	if (WebSocket.IsValid() && bIsConnected)
	{
		UE_LOG(LogZhoClient, Warning, TEXT("Already connected to %s"), *ServerUrl);
		return;
	}

	ServerUrl = Url;
	
	// 创建 WebSocket
	WebSocket = FWebSocketsModule::Get().CreateWebSocket(Url, TEXT(""));

	// 绑定事件
	WebSocket->OnConnected().AddUObject(this, &UZhoWebSocket::OnWebSocketConnected);
	WebSocket->OnConnectionError().AddUObject(this, &UZhoWebSocket::OnWebSocketConnectionError);
	WebSocket->OnClosed().AddUObject(this, &UZhoWebSocket::OnWebSocketClosed);
	WebSocket->OnMessage().AddUObject(this, &UZhoWebSocket::OnWebSocketMessage);

	UE_LOG(LogZhoClient, Log, TEXT("Connecting to Zho IDE at %s..."), *Url);
	WebSocket->Connect();
}

void UZhoWebSocket::Disconnect()
{
	if (WebSocket.IsValid())
	{
		WebSocket->Close();
		WebSocket.Reset();
	}
	bIsConnected = false;
}

void UZhoWebSocket::SendMessage(const FString& Message)
{
	if (!WebSocket.IsValid() || !bIsConnected)
	{
		UE_LOG(LogZhoClient, Warning, TEXT("Cannot send message: not connected"));
		return;
	}

	WebSocket->Send(Message);
}

void UZhoWebSocket::SendJson(const FString& Type, const TMap<FString, FString>& Data)
{
	TSharedRef<FJsonObject> JsonObject = MakeShared<FJsonObject>();
	JsonObject->SetStringField(TEXT("type"), Type);
	
	TSharedRef<FJsonObject> DataObject = MakeShared<FJsonObject>();
	for (const auto& Pair : Data)
	{
		DataObject->SetStringField(Pair.Key, Pair.Value);
	}
	JsonObject->SetObjectField(TEXT("data"), DataObject);
	
	// 添加时间戳
	JsonObject->SetNumberField(TEXT("timestamp"), FDateTime::UtcNow().ToUnixTimestamp() * 1000);

	FString OutputString;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutputString);
	FJsonSerializer::Serialize(JsonObject, Writer);

	SendMessage(OutputString);
}

bool UZhoWebSocket::IsConnected() const
{
	return bIsConnected;
}

void UZhoWebSocket::OnWebSocketConnected()
{
	UE_LOG(LogZhoClient, Log, TEXT("Connected to Zho IDE at %s"), *ServerUrl);
	bIsConnected = true;
	OnConnected.Broadcast(true);

	// 发送注册消息
	TMap<FString, FString> RegData;
	RegData.Add(TEXT("nodeId"), TEXT("ue5-client"));
	RegData.Add(TEXT("nodeType"), TEXT("ue5"));
	SendJson(TEXT("register"), RegData);
}

void UZhoWebSocket::OnWebSocketConnectionError(const FString& Error)
{
	UE_LOG(LogZhoClient, Error, TEXT("WebSocket connection error: %s"), *Error);
	bIsConnected = false;
	OnConnected.Broadcast(false);
}

void UZhoWebSocket::OnWebSocketClosed(int32 StatusCode, const FString& Reason, bool bWasClean)
{
	UE_LOG(LogZhoClient, Log, TEXT("WebSocket closed: %d - %s"), StatusCode, *Reason);
	bIsConnected = false;
	OnDisconnected.Broadcast();
}

void UZhoWebSocket::OnWebSocketMessage(const FString& Message)
{
	UE_LOG(LogZhoClient, Verbose, TEXT("Received: %s"), *Message);
	OnMessage.Broadcast(Message);
}
